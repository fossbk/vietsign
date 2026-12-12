const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { Readable } = require("node:stream");
const express = require("express");
const { createUploadProxyRouter } = require("../src/routes/uploadProxy.routes");
const { initMinio } = require("../src/utils/minio");

function createStubMinio(objects = {}) {
  const store = new Map(Object.entries(objects));
  const notFound = () => {
    const err = new Error("Not found");
    err.code = "NoSuchKey";
    return err;
  };
  return {
    async statObject(_bucket, key) {
      const entry = store.get(key);
      if (!entry) throw notFound();
      return {
        size: entry.body.length,
        metaData: entry.contentType ? { "content-type": entry.contentType } : {},
      };
    },
    async getObject(_bucket, key) {
      const entry = store.get(key);
      if (!entry) throw notFound();
      return Readable.from([entry.body]);
    },
    async getPartialObject(_bucket, key, offset, length) {
      const entry = store.get(key);
      if (!entry) throw notFound();
      const end = length === undefined || length === 0 ? entry.body.length : offset + length;
      return Readable.from([entry.body.subarray(offset, end)]);
    },
  };
}

async function startProxyServer(t, options) {
  const app = express();
  app.use(createUploadProxyRouter(options));
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  return `http://127.0.0.1:${server.address().port}`;
}

test("serves full objects with 200 OK, Accept-Ranges, Content-Type, HEAD, and backward-compatible route aliases", async (t) => {
  const payload = Buffer.from("0123456789abcdef");
  const minioClient = createStubMinio({
    "vocabularies/sample.mp4": { body: payload, contentType: "video/mp4" },
  });
  const base = await startProxyServer(t, {
    minioClient,
    bucketName: "vietsign",
    uploadsDir: "__nonexistent_uploads_dir__",
    guards: [],
  });

  for (const route of [
    "/uploads/vocabularies/sample.mp4",
    "/upload/vietsign/vocabularies/sample.mp4",
    "/vietsign/vocabularies/sample.mp4",
  ]) {
    const res = await fetch(`${base}${route}`);
    assert.equal(res.status, 200, `expected 200 for ${route}`);
    assert.equal(res.headers.get("accept-ranges"), "bytes");
    assert.equal(res.headers.get("content-type"), "video/mp4");
    assert.equal(res.headers.get("content-length"), "16");
    assert.deepEqual(Buffer.from(await res.arrayBuffer()), payload);
  }

  const wrongBucket = await fetch(`${base}/upload/other-bucket/vocabularies/sample.mp4`);
  assert.equal(wrongBucket.status, 404);

  const head = await fetch(`${base}/uploads/vocabularies/sample.mp4`, { method: "HEAD" });
  assert.equal(head.status, 200);
  assert.equal(head.headers.get("accept-ranges"), "bytes");
  assert.equal(head.headers.get("content-type"), "video/mp4");
  assert.equal(head.headers.get("content-length"), "16");
  assert.equal((await head.arrayBuffer()).byteLength, 0);
});

test("serves valid single byte-range requests with 206 Partial Content via MinIO partial reads", async (t) => {
  const payload = Buffer.from("0123456789abcdef");
  const stub = createStubMinio({
    "vocabularies/sample.mp4": { body: payload, contentType: "video/mp4" },
  });
  const minioClient = {
    statObject: stub.statObject,
    getPartialObject: stub.getPartialObject,
    async getObject() {
      throw new Error("Ranged requests must use getPartialObject rather than full getObject");
    },
  };
  const base = await startProxyServer(t, {
    minioClient,
    bucketName: "vietsign",
    uploadsDir: "__nonexistent_uploads_dir__",
    guards: [],
  });

  const cases = [
    { range: "bytes=2-5", contentRange: "bytes 2-5/16", length: "4", body: "2345" },
    { range: "bytes=0-0", contentRange: "bytes 0-0/16", length: "1", body: "0" },
    { range: "bytes=10-", contentRange: "bytes 10-15/16", length: "6", body: "abcdef" },
    { range: "bytes=-4", contentRange: "bytes 12-15/16", length: "4", body: "cdef" },
    { range: "bytes=12-999", contentRange: "bytes 12-15/16", length: "4", body: "cdef" },
    { range: "bytes=-999", contentRange: "bytes 0-15/16", length: "16", body: "0123456789abcdef" },
  ];

  for (const c of cases) {
    const res = await fetch(`${base}/uploads/vocabularies/sample.mp4`, {
      headers: { Range: c.range },
    });
    assert.equal(res.status, 206, `expected 206 for ${c.range}`);
    assert.equal(res.headers.get("accept-ranges"), "bytes");
    assert.equal(res.headers.get("content-type"), "video/mp4");
    assert.equal(res.headers.get("content-range"), c.contentRange);
    assert.equal(res.headers.get("content-length"), c.length);
    assert.equal(await res.text(), c.body);
  }

  const headRange = await fetch(`${base}/uploads/vocabularies/sample.mp4`, {
    method: "HEAD",
    headers: { Range: "bytes=2-5" },
  });
  assert.equal(headRange.status, 206);
  assert.equal(headRange.headers.get("content-range"), "bytes 2-5/16");
  assert.equal(headRange.headers.get("content-length"), "4");
  assert.equal((await headRange.arrayBuffer()).byteLength, 0);
});

test("returns 416 Range Not Satisfiable with Content-Range bytes */<size> for invalid or out-of-bounds ranges", async (t) => {
  const minioClient = createStubMinio({
    "vocabularies/sample.mp4": { body: Buffer.from("0123456789abcdef"), contentType: "video/mp4" },
    "vocabularies/empty.mp4": { body: Buffer.alloc(0), contentType: "video/mp4" },
  });
  const base = await startProxyServer(t, {
    minioClient,
    bucketName: "vietsign",
    uploadsDir: "__nonexistent_uploads_dir__",
    guards: [],
  });

  for (const invalidRange of [
    "bytes=16-20",
    "bytes=99-100",
    "bytes=8-3",
    "bytes=-",
    "bytes=-0",
    "bytes=0-1, 4-5",
    "items=0-5",
    "invalid",
  ]) {
    const res = await fetch(`${base}/uploads/vocabularies/sample.mp4`, {
      headers: { Range: invalidRange },
    });
    assert.equal(res.status, 416, `expected 416 for ${invalidRange}`);
    assert.equal(res.headers.get("accept-ranges"), "bytes");
    assert.equal(res.headers.get("content-range"), "bytes */16");
  }

  for (const emptyRange of ["bytes=0-0", "bytes=0-", "bytes=-1"]) {
    const res = await fetch(`${base}/uploads/vocabularies/empty.mp4`, {
      headers: { Range: emptyRange },
    });
    assert.equal(res.status, 416, `expected 416 on empty object for ${emptyRange}`);
    assert.equal(res.headers.get("content-range"), "bytes */0");
  }
});

test("resolves percent-encoded Vietnamese NFC and NFD filenames cleanly and returns 404/500 on missing or failing storage", async (t) => {
  const acCamNfcKey = "vocabularies/0439_ác cảm.mp4".normalize("NFC");
  const legacyNfdKey = "vocabularies/legacy_ác.mp4".normalize("NFD");
  assert.notEqual(acCamNfcKey, acCamNfcKey.normalize("NFD"));
  assert.notEqual(legacyNfdKey, legacyNfdKey.normalize("NFC"));

  const acCamBytes = Buffer.from("FTYP-AC-CAM-VIDEO");
  const legacyBytes = Buffer.from("LEGACY-NFD-VIDEO");
  const stub = createStubMinio({
    [acCamNfcKey]: { body: acCamBytes, contentType: "video/mp4" },
    [legacyNfdKey]: { body: legacyBytes, contentType: "video/mp4" },
  });
  const minioClient = {
    async statObject(bucket, key) {
      if (key === "vocabularies/boom.mp4") {
        throw new Error("Storage is temporarily unavailable");
      }
      return stub.statObject(bucket, key);
    },
    getObject: stub.getObject,
    getPartialObject: stub.getPartialObject,
  };
  const base = await startProxyServer(t, {
    minioClient,
    bucketName: "vietsign",
    uploadsDir: "__nonexistent_uploads_dir__",
    guards: [],
  });

  // 1. Percent-encoded NFC Vietnamese URL
  const nfcFull = await fetch(`${base}/uploads/vocabularies/0439_%C3%A1c%20c%E1%BA%A3m.mp4`);
  assert.equal(nfcFull.status, 200);
  assert.equal(nfcFull.headers.get("content-type"), "video/mp4");
  assert.deepEqual(Buffer.from(await nfcFull.arrayBuffer()), acCamBytes);

  // 2. Percent-encoded NFD Vietnamese URL resolving against NFC object key (full + 206 range)
  const nfdFull = await fetch(`${base}/uploads/vocabularies/0439_a%CC%81c%20ca%CC%89m.mp4`);
  assert.equal(nfdFull.status, 200);
  assert.deepEqual(Buffer.from(await nfdFull.arrayBuffer()), acCamBytes);

  const nfdRange = await fetch(`${base}/uploads/vocabularies/0439_a%CC%81c%20ca%CC%89m.mp4`, {
    headers: { Range: "bytes=0-3" },
  });
  assert.equal(nfdRange.status, 206);
  assert.equal(nfdRange.headers.get("content-range"), "bytes 0-3/17");
  assert.equal(await nfdRange.text(), "FTYP");

  // 3. NFC URL falling back to legacy NFD object key when NFC key is missing
  const fallback = await fetch(`${base}/uploads/vocabularies/legacy_%C3%A1c.mp4`);
  assert.equal(fallback.status, 200);
  assert.deepEqual(Buffer.from(await fallback.arrayBuffer()), legacyBytes);

  // 4. Missing Vietnamese object returns 404
  const missing = await fetch(`${base}/uploads/vocabularies/kh%C3%B4ng_t%E1%BB%93n_t%E1%BA%A1i.mp4`);
  assert.equal(missing.status, 404);

  // 5. Storage failure returns 500 without Content-Range leakage
  const failed = await fetch(`${base}/uploads/vocabularies/boom.mp4`, {
    headers: { Range: "bytes=0-3" },
  });
  assert.equal(failed.status, 500);
  assert.equal(failed.headers.get("content-range"), null);
});

test("blocks path traversal and unauthorized curriculum-practice requests with 403 while serving safe local files", async (t) => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "vietsign-upload-proxy-"));
  t.after(() => fs.rmSync(tempRoot, { recursive: true, force: true }));

  const uploadsDir = path.join(tempRoot, "uploads");
  fs.mkdirSync(path.join(uploadsDir, "vocabularies"), { recursive: true });
  fs.mkdirSync(path.join(uploadsDir, "curriculum-practice"), { recursive: true });
  fs.writeFileSync(path.join(tempRoot, "outside.txt"), "TOP-SECRET");
  fs.writeFileSync(path.join(uploadsDir, "vocabularies", "local.mp4"), "LOCAL-MP4-DATA");
  fs.writeFileSync(path.join(uploadsDir, "curriculum-practice", "clip.webm"), "PRIVATE-LOCAL");

  let storageTouched = false;
  const stub = createStubMinio({
    "curriculum-practice/clip.webm": { body: Buffer.from("PRIVATE-MINIO"), contentType: "video/webm" },
    "vocabularies/public.mp4": { body: Buffer.from("PUBLIC-MINIO"), contentType: "video/mp4" },
  });
  const minioClient = {
    async statObject(bucket, key) {
      storageTouched = true;
      return stub.statObject(bucket, key);
    },
    async getObject(bucket, key) {
      storageTouched = true;
      return stub.getObject(bucket, key);
    },
    async getPartialObject(bucket, key, offset, length) {
      storageTouched = true;
      return stub.getPartialObject(bucket, key, offset, length);
    },
  };

  const guardCurriculum = async (req, res, key) => {
    if (key.toLowerCase().startsWith("curriculum-practice/")) {
      if (req.headers["x-unauthenticated"] === "1") {
        res.status(401).json({ message: "Unauthorized" });
        return;
      }
      const err = new Error("Forbidden curriculum recording");
      err.status = 403;
      throw err;
    }
  };

  const base = await startProxyServer(t, {
    minioClient,
    bucketName: "vietsign",
    uploadsDir,
    guards: [guardCurriculum],
  });

  // Path traversal attempts must return 403 without touching storage or escaping uploadsDir
  for (const traversal of [
    "/uploads/..%2Foutside.txt",
    "/uploads/vocabularies/..%2F..%2Foutside.txt",
    "/uploads/vocabularies%5C..%5C..%5Coutside.txt",
    "/uploads/%2Fetc%2Fpasswd",
    "/uploads/vocabularies/file%00.mp4",
  ]) {
    const res = await fetch(`${base}${traversal}`);
    assert.equal(res.status, 403, `expected 403 for traversal ${traversal}`);
  }
  assert.equal(storageTouched, false, "traversal requests must not touch MinIO");

  // Unauthorized curriculum-practice/* must stay blocked across all route aliases (local & MinIO)
  for (const route of [
    "/uploads/curriculum-practice/clip.webm",
    "/upload/vietsign/curriculum-practice/clip.webm",
    "/vietsign/curriculum-practice/clip.webm",
    "/uploads/CURRICULUM-PRACTICE/clip.webm",
  ]) {
    const res = await fetch(`${base}${route}`);
    assert.equal(res.status, 403, `expected 403 for ${route}`);
  }
  assert.equal(storageTouched, false, "blocked curriculum-practice requests must not touch MinIO");

  // Direct guard response (e.g. 401 from authRequired) stops without falling through
  const unauth = await fetch(`${base}/uploads/curriculum-practice/clip.webm`, {
    headers: { "x-unauthenticated": "1" },
  });
  assert.equal(unauth.status, 401);
  assert.equal(storageTouched, false);

  // Safe local file inside uploadsDir is served with 200 and supports Range 206
  const localFull = await fetch(`${base}/uploads/vocabularies/local.mp4`);
  assert.equal(localFull.status, 200);
  assert.equal(await localFull.text(), "LOCAL-MP4-DATA");

  const localRange = await fetch(`${base}/uploads/vocabularies/local.mp4`, {
    headers: { Range: "bytes=0-4" },
  });
  assert.equal(localRange.status, 206);
  assert.equal(localRange.headers.get("content-range"), "bytes 0-4/14");
  assert.equal(await localRange.text(), "LOCAL");
  assert.equal(storageTouched, false, "existing local files should serve without hitting MinIO");

  // Missing local file falls through to MinIO
  const minioFallback = await fetch(`${base}/uploads/vocabularies/public.mp4`);
  assert.equal(minioFallback.status, 200);
  assert.equal(await minioFallback.text(), "PUBLIC-MINIO");
  assert.equal(storageTouched, true);
});

test("initMinio idempotently ensures public allow and private deny policies even when vietsign bucket already exists", async () => {
  const buckets = new Set(["vietsign", "vietsign-practice-private"]);
  const policies = new Map([
    ["vietsign-practice-private", JSON.stringify({ Version: "2012-10-17", Statement: [{ Effect: "Allow", Principal: { AWS: ["*"] }, Action: ["s3:GetObject"], Resource: ["arn:aws:s3:::vietsign-practice-private/*"] }] })],
  ]);

  const fakeClient = {
    async bucketExists(name) {
      return buckets.has(name);
    },
    async makeBucket(name) {
      buckets.add(name);
    },
    async getBucketPolicy(name) {
      if (!policies.has(name) || policies.get(name) === "") {
        const err = new Error("NoSuchBucketPolicy");
        err.code = "NoSuchBucketPolicy";
        throw err;
      }
      return policies.get(name);
    },
    async setBucketPolicy(name, policyJson) {
      policies.set(name, policyJson);
    },
  };

  // Case 1: Pre-existing vietsign bucket with no policy, and accidentally public private bucket
  await initMinio({ client: fakeClient, bucket: "vietsign", practiceBucket: "vietsign-practice-private" });

  assert.equal(policies.get("vietsign-practice-private"), "");
  const afterFirst = JSON.parse(policies.get("vietsign"));
  const publicAllows = afterFirst.Statement.filter(
    (s) =>
      s.Effect === "Allow" &&
      s.Principal?.AWS?.includes("*") &&
      s.Action?.includes("s3:GetObject") &&
      s.Resource?.includes("arn:aws:s3:::vietsign/*"),
  );
  assert.equal(publicAllows.length, 1, "expected exactly one public read allow statement");
  assert.equal(
    afterFirst.Statement.filter(
      (s) =>
        s.Sid === "CurriculumPracticePrivate" &&
        s.Effect === "Deny" &&
        s.Resource?.includes("arn:aws:s3:::vietsign/curriculum-practice/*"),
    ).length,
    1,
    "expected CurriculumPracticePrivate deny statement",
  );
  assert.equal(
    afterFirst.Statement.filter(
      (s) =>
        s.Sid === "ExamPracticePrivate" &&
        s.Effect === "Deny" &&
        s.Resource?.includes("arn:aws:s3:::vietsign/exam-practice/*"),
    ).length,
    1,
    "expected ExamPracticePrivate deny statement",
  );

  // Case 2: Re-running initMinio is idempotent and does not duplicate statements
  await initMinio({ client: fakeClient, bucket: "vietsign", practiceBucket: "vietsign-practice-private" });
  const afterSecond = JSON.parse(policies.get("vietsign"));
  assert.deepEqual(afterSecond, afterFirst);

  // Case 3: Legacy Sid-less public allow statement + unrelated custom statement are normalized without duplication
  policies.set(
    "vietsign",
    JSON.stringify({
      Version: "2012-10-17",
      Statement: [
        {
          Effect: "Allow",
          Principal: { AWS: ["*"] },
          Action: ["s3:GetObject"],
          Resource: ["arn:aws:s3:::vietsign/*"],
        },
        {
          Sid: "CustomAuditRule",
          Effect: "Allow",
          Principal: { AWS: ["arn:aws:iam:::user/auditor"] },
          Action: ["s3:ListBucket"],
          Resource: ["arn:aws:s3:::vietsign"],
        },
      ],
    }),
  );
  await initMinio({ client: fakeClient, bucket: "vietsign", practiceBucket: "vietsign-practice-private" });
  const afterLegacy = JSON.parse(policies.get("vietsign"));
  assert.equal(
    afterLegacy.Statement.filter(
      (s) => s.Effect === "Allow" && s.Principal?.AWS?.includes("*") && s.Resource?.includes("arn:aws:s3:::vietsign/*"),
    ).length,
    1,
    "legacy Sid-less public allow must not be duplicated",
  );
  assert.equal(
    afterLegacy.Statement.some((s) => s.Sid === "CustomAuditRule"),
    true,
    "unrelated custom policy statements should be preserved",
  );

  // Case 4: Fresh buckets that do not exist yet are created with full policies
  buckets.clear();
  policies.clear();
  await initMinio({ client: fakeClient, bucket: "vietsign", practiceBucket: "vietsign-practice-private" });
  assert.equal(buckets.has("vietsign"), true);
  assert.equal(buckets.has("vietsign-practice-private"), true);
  assert.equal(policies.get("vietsign-practice-private"), "");
  assert.deepEqual(JSON.parse(policies.get("vietsign")), afterFirst);
});

test("re-runs guards on NFC-to-NFD fallback keys, clears headers on pre-flush 206 stream errors, and wires default production guards", async (t) => {
  const nfdProtectedKey = "legacy/bài_nộp_ác.mp4".normalize("NFD");
  assert.notEqual(nfdProtectedKey, nfdProtectedKey.normalize("NFC"));

  let partialReadCalled = false;
  const stub = createStubMinio({
    [nfdProtectedKey]: { body: Buffer.from("PROTECTED-NFD-VIDEO"), contentType: "video/mp4" },
    "vocabularies/stream-error.mp4": { body: Buffer.from("0123456789abcdef"), contentType: "video/mp4" },
    "curriculum-practice/secret.webm": { body: Buffer.from("SECRET-CURRICULUM"), contentType: "video/webm" },
    "exam-practice/secret.webm": { body: Buffer.from("SECRET-EXAM"), contentType: "video/webm" },
  });

  const minioClient = {
    statObject: stub.statObject,
    getObject: stub.getObject,
    async getPartialObject(bucket, key, offset, length) {
      if (key === "vocabularies/stream-error.mp4") {
        const broken = new Readable({
          read() {
            this.destroy(new Error("Simulated mid-setup stream failure"));
          },
        });
        return broken;
      }
      partialReadCalled = true;
      return stub.getPartialObject(bucket, key, offset, length);
    },
  };

  // 1. Guard matching only the exact NFD stored key must still block when requested via NFC URL
  const guardedBase = await startProxyServer(t, {
    minioClient,
    bucketName: "vietsign",
    uploadsDir: "__nonexistent_uploads_dir__",
    guards: [
      async (_req, _res, key) => {
        if (key === nfdProtectedKey) {
          const err = new Error("Protected legacy NFD video");
          err.status = 403;
          throw err;
        }
      },
    ],
  });

  const blockedFallback = await fetch(
    `${guardedBase}/uploads/legacy/b%C3%A0i_n%E1%BB%99p_%C3%A1c.mp4`,
    { headers: { Range: "bytes=0-3" } },
  );
  assert.equal(blockedFallback.status, 403);
  assert.equal(partialReadCalled, false, "blocked NFD fallback must not read object bytes");

  // 2. Pre-flush stream error on a 206 request returns 500 without leaking Content-Range or video/mp4 Content-Type
  const brokenRange = await fetch(`${guardedBase}/uploads/vocabularies/stream-error.mp4`, {
    headers: { Range: "bytes=0-3" },
  });
  assert.equal(brokenRange.status, 500);
  assert.equal(brokenRange.headers.get("content-range"), null);
  assert.notEqual(brokenRange.headers.get("content-type"), "video/mp4");

  // 3. Default production guards (without overriding options.guards) block curriculum-practice/* and exam-practice/*
  let defaultGuardStorageTouched = false;
  const untouchedMinio = {
    async statObject() {
      defaultGuardStorageTouched = true;
      throw new Error("Default guards should block before MinIO");
    },
    async getObject() {
      defaultGuardStorageTouched = true;
      throw new Error("Default guards should block before MinIO");
    },
    async getPartialObject() {
      defaultGuardStorageTouched = true;
      throw new Error("Default guards should block before MinIO");
    },
  };
  const defaultBase = await startProxyServer(t, {
    minioClient: untouchedMinio,
    bucketName: "vietsign",
    uploadsDir: "__nonexistent_uploads_dir__",
  });

  assert.equal((await fetch(`${defaultBase}/uploads/curriculum-practice/secret.webm`)).status, 401);
  assert.equal((await fetch(`${defaultBase}/uploads/exam-practice/secret.webm`)).status, 403);
  assert.equal((await fetch(`${defaultBase}/upload/vietsign/exam-practice/secret.webm`)).status, 403);
  assert.equal((await fetch(`${defaultBase}/vietsign/exam-practice/secret.webm`)).status, 403);
  assert.equal(defaultGuardStorageTouched, false);
});

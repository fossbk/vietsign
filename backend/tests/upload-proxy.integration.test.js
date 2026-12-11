const test = require("node:test");
const assert = require("node:assert/strict");
const { randomBytes } = require("node:crypto");
const express = require("express");
const { createUploadProxyRouter } = require("../src/routes/uploadProxy.routes");

test(
  "upload proxy + initMinio integration against disposable MinIO: 200/206/416/404/403, NFC Vietnamese keys, and bucket policies",
  { skip: !process.env.CURRICULUM_TEST_MINIO_PORT },
  async () => {
    const suffix = randomBytes(6).toString("hex");
    const bucket = `upload-proxy-test-${suffix}`;
    const practiceBucket = `${bucket}-practice-private`;
    const minioPort = process.env.CURRICULUM_TEST_MINIO_PORT;

    Object.assign(process.env, {
      MINIO_ENDPOINT: "127.0.0.1",
      MINIO_PORT: minioPort,
      MINIO_ACCESS_KEY: process.env.CURRICULUM_TEST_MINIO_ACCESS_KEY || "g1testadmin",
      MINIO_SECRET_KEY: process.env.CURRICULUM_TEST_MINIO_SECRET_KEY || "g1-fixture-only",
      MINIO_BUCKET_NAME: bucket,
      MINIO_PRACTICE_BUCKET_NAME: practiceBucket,
      MINIO_USE_SSL: "false",
    });

    const minioModulePath = require.resolve("../src/utils/minio");
    delete require.cache[minioModulePath];
    const storage = require("../src/utils/minio");
    const { minioClient, initMinio } = storage;

    const acCamKey = "vocabularies/0439_ác cảm.mp4".normalize("NFC");
    const legacyCurriculumKey = "curriculum-practice/legacy.webm";
    const legacyExamKey = "exam-practice/legacy.webm";
    const privateClipKey = "curriculum-practice/private.webm";
    const videoBytes = Buffer.from("0000ftypisom-vietsign-ac-cam-mp4-payload-bytes");
    const webmBytes = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 1, 2, 3, 4, 5, 6, 7, 8]);

    let server;
    try {
      // Simulate an already-existing public bucket with no policy and a private bucket with an overly permissive policy.
      await minioClient.makeBucket(bucket, "us-east-1");
      await minioClient.makeBucket(practiceBucket, "us-east-1");
      await minioClient.setBucketPolicy(
        practiceBucket,
        JSON.stringify({
          Version: "2012-10-17",
          Statement: [
            {
              Effect: "Allow",
              Principal: { AWS: ["*"] },
              Action: ["s3:GetObject"],
              Resource: [`arn:aws:s3:::${practiceBucket}/*`],
            },
          ],
        }),
      );

      // Run initMinio twice to verify idempotency on pre-existing buckets.
      await initMinio();
      await initMinio();

      await minioClient.putObject(bucket, acCamKey, videoBytes, videoBytes.length, {
        "Content-Type": "video/mp4",
      });
      await minioClient.putObject(bucket, legacyCurriculumKey, webmBytes, webmBytes.length, {
        "Content-Type": "video/webm",
      });
      await minioClient.putObject(bucket, legacyExamKey, webmBytes, webmBytes.length, {
        "Content-Type": "video/webm",
      });
      await minioClient.putObject(practiceBucket, privateClipKey, webmBytes, webmBytes.length, {
        "Content-Type": "video/webm",
      });

      // Verify real anonymous S3 bucket policy enforcement directly against MinIO.
      const minioBase = `http://127.0.0.1:${minioPort}`;
      const directPublic = await fetch(`${minioBase}/${bucket}/vocabularies/0439_%C3%A1c%20c%E1%BA%A3m.mp4`);
      assert.equal(directPublic.status, 200, "public vietsign objects must allow anonymous GET");
      assert.deepEqual(Buffer.from(await directPublic.arrayBuffer()), videoBytes);

      assert.equal(
        (await fetch(`${minioBase}/${bucket}/${legacyCurriculumKey}`)).status,
        403,
        "curriculum-practice/* in public bucket must deny anonymous GET",
      );
      assert.equal(
        (await fetch(`${minioBase}/${bucket}/${legacyExamKey}`)).status,
        403,
        "exam-practice/* in public bucket must deny anonymous GET",
      );
      assert.equal(
        (await fetch(`${minioBase}/${practiceBucket}/${privateClipKey}`)).status,
        403,
        "practice private bucket must deny anonymous GET",
      );

      // Verify Express upload proxy over real MinIO.
      const app = express();
      app.use(
        createUploadProxyRouter({
          minioClient,
          bucketName: bucket,
          uploadsDir: "__nonexistent_uploads_dir__",
          guards: [
            async (_req, _res, key) => {
              if (key.toLowerCase().startsWith("curriculum-practice/")) {
                const err = new Error("Forbidden curriculum recording");
                err.status = 403;
                throw err;
              }
            },
          ],
        }),
      );
      server = app.listen(0, "127.0.0.1");
      await new Promise((resolve) => server.once("listening", resolve));
      const base = `http://127.0.0.1:${server.address().port}`;

      // 200 OK full streaming (NFC percent-encoded Vietnamese URL + backward-compatible aliases)
      for (const route of [
        "/uploads/vocabularies/0439_%C3%A1c%20c%E1%BA%A3m.mp4",
        `/upload/${bucket}/vocabularies/0439_%C3%A1c%20c%E1%BA%A3m.mp4`,
        `/${bucket}/vocabularies/0439_%C3%A1c%20c%E1%BA%A3m.mp4`,
      ]) {
        const res = await fetch(`${base}${route}`);
        assert.equal(res.status, 200, `expected 200 for ${route}`);
        assert.equal(res.headers.get("accept-ranges"), "bytes");
        assert.equal(res.headers.get("content-type"), "video/mp4");
        assert.equal(res.headers.get("content-length"), String(videoBytes.length));
        assert.deepEqual(Buffer.from(await res.arrayBuffer()), videoBytes);
      }

      // HEAD check
      const head = await fetch(`${base}/uploads/vocabularies/0439_%C3%A1c%20c%E1%BA%A3m.mp4`, {
        method: "HEAD",
      });
      assert.equal(head.status, 200);
      assert.equal(head.headers.get("accept-ranges"), "bytes");
      assert.equal(head.headers.get("content-type"), "video/mp4");
      assert.equal(head.headers.get("content-length"), String(videoBytes.length));

      // NFD-encoded Vietnamese URL resolves against NFC key stored in real MinIO
      const nfdRes = await fetch(`${base}/uploads/vocabularies/0439_a%CC%81c%20ca%CC%89m.mp4`);
      assert.equal(nfdRes.status, 200);
      assert.deepEqual(Buffer.from(await nfdRes.arrayBuffer()), videoBytes);

      // 206 Partial Content (bounded, open-ended, suffix) via real MinIO getPartialObject
      const bounded = await fetch(`${base}/uploads/vocabularies/0439_%C3%A1c%20c%E1%BA%A3m.mp4`, {
        headers: { Range: "bytes=4-11" },
      });
      assert.equal(bounded.status, 206);
      assert.equal(bounded.headers.get("accept-ranges"), "bytes");
      assert.equal(bounded.headers.get("content-type"), "video/mp4");
      assert.equal(bounded.headers.get("content-range"), `bytes 4-11/${videoBytes.length}`);
      assert.equal(bounded.headers.get("content-length"), "8");
      assert.deepEqual(Buffer.from(await bounded.arrayBuffer()), videoBytes.subarray(4, 12));

      const openEnded = await fetch(`${base}/uploads/vocabularies/0439_%C3%A1c%20c%E1%BA%A3m.mp4`, {
        headers: { Range: "bytes=35-" },
      });
      assert.equal(openEnded.status, 206);
      assert.equal(
        openEnded.headers.get("content-range"),
        `bytes 35-${videoBytes.length - 1}/${videoBytes.length}`,
      );
      assert.deepEqual(Buffer.from(await openEnded.arrayBuffer()), videoBytes.subarray(35));

      const suffixRange = await fetch(`${base}/uploads/vocabularies/0439_%C3%A1c%20c%E1%BA%A3m.mp4`, {
        headers: { Range: "bytes=-5" },
      });
      assert.equal(suffixRange.status, 206);
      assert.equal(
        suffixRange.headers.get("content-range"),
        `bytes ${videoBytes.length - 5}-${videoBytes.length - 1}/${videoBytes.length}`,
      );
      assert.deepEqual(Buffer.from(await suffixRange.arrayBuffer()), videoBytes.subarray(-5));

      // 416 Range Not Satisfiable
      const outOfBounds = await fetch(`${base}/uploads/vocabularies/0439_%C3%A1c%20c%E1%BA%A3m.mp4`, {
        headers: { Range: "bytes=9999-10000" },
      });
      assert.equal(outOfBounds.status, 416);
      assert.equal(outOfBounds.headers.get("content-range"), `bytes */${videoBytes.length}`);

      // 404 missing key
      const missing = await fetch(`${base}/uploads/vocabularies/kh%C3%B4ng_t%E1%BB%93n_t%E1%BA%A1i.mp4`);
      assert.equal(missing.status, 404);

      // 403 unauthorized curriculum-practice/* and path traversal
      assert.equal((await fetch(`${base}/uploads/${legacyCurriculumKey}`)).status, 403);
      assert.equal((await fetch(`${base}/uploads/..%2F${legacyCurriculumKey}`)).status, 403);
    } finally {
      if (server) {
        await new Promise((resolve) => server.close(resolve));
      }
      for (const key of [acCamKey, legacyCurriculumKey, legacyExamKey]) {
        await minioClient.removeObject(bucket, key).catch(() => {});
      }
      await minioClient.removeObject(practiceBucket, privateClipKey).catch(() => {});
      await minioClient.removeBucket(bucket).catch(() => {});
      await minioClient.removeBucket(practiceBucket).catch(() => {});
    }
  },
);

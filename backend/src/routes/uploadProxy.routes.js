const express = require("express");
const fs = require("fs");
const path = require("path");

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function hasPathTraversal(key) {
  if (typeof key !== "string" || key.length === 0) {
    return true;
  }
  if (/[\u0000-\u001f\\:]/u.test(key) || key.startsWith("/")) {
    return true;
  }
  const segments = key.split("/");
  return segments.some((segment) => segment === "." || segment === "..");
}

function defaultGuards() {
  return [
    (req, res, key) =>
      require("../features/curriculum/services/curriculumVideo.service").guardLegacy(req, res, key),
    (req, res, key) =>
      require("../features/teaching-management/services/practiceMedia.service").guardLegacy(req, res, key),
  ];
}

async function runGuards(guards, req, res, key) {
  try {
    for (const guard of guards) {
      await guard(req, res, key);
      if (res.headersSent) {
        return false;
      }
    }
    return true;
  } catch (err) {
    if (!res.headersSent) {
      res.status(err.status || 403).json({ message: err.message });
    }
    return false;
  }
}

function parseSingleByteRange(rangeHeader, size) {
  const trimmed = String(rangeHeader).trim();
  const match = trimmed.match(/^bytes=(\d*)-(\d*)$/);
  if (!match || (!match[1] && !match[2])) {
    return null;
  }
  let start = 0;
  let end = size - 1;
  if (!match[1]) {
    const suffixLength = Number(match[2]);
    if (!Number.isSafeInteger(suffixLength) || suffixLength <= 0) {
      return null;
    }
    start = Math.max(0, size - suffixLength);
  } else {
    start = Number(match[1]);
    end = match[2] ? Math.min(end, Number(match[2])) : end;
  }
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end || start >= size) {
    return null;
  }
  return { start, end, length: end - start + 1 };
}

function isNotFoundError(err) {
  return Boolean(err && (err.code === "NoSuchKey" || err.code === "NotFound" || err.statusCode === 404));
}

function buildLookupKeys(rawKey) {
  const nfcKey = rawKey.normalize("NFC");
  const nfdKey = nfcKey.normalize("NFD");
  return [...new Set([nfcKey, rawKey, nfdKey])];
}

async function resolveMinioObject(minioClient, bucket, rawKey) {
  const candidates = buildLookupKeys(rawKey);
  let lastNotFound = null;
  for (const candidate of candidates) {
    try {
      const stat = await minioClient.statObject(bucket, candidate);
      return { stat, objectKey: candidate };
    } catch (err) {
      if (isNotFoundError(err)) {
        lastNotFound = err;
        continue;
      }
      throw err;
    }
  }
  throw lastNotFound;
}

function createUploadProxyRouter(options = {}) {
  const router = express.Router();
  const getStorage = () => {
    if (options.minioClient && options.bucketName) {
      return { minioClient: options.minioClient, bucketName: options.bucketName };
    }
    const defaults = require("../utils/minio");
    return {
      minioClient: options.minioClient || defaults.minioClient,
      bucketName: options.bucketName || defaults.bucketName,
    };
  };

  const bucketName = options.bucketName || require("../utils/minio").bucketName;
  const uploadsDir = options.uploadsDir || path.join(__dirname, "../../uploads");
  const getGuards = () => (Array.isArray(options.guards) ? options.guards : defaultGuards());

  const streamUploadedObject = async (req, res, rawObjectKey) => {
    if (hasPathTraversal(rawObjectKey)) {
      return res.sendStatus(403);
    }
    const normalizedKey = rawObjectKey.normalize("NFC");
    if (hasPathTraversal(normalizedKey)) {
      return res.sendStatus(403);
    }

    const guards = getGuards();
    if (!(await runGuards(guards, req, res, normalizedKey))) {
      return;
    }

    // Try local disk first (preserving existing behavior for legacy local files)
    for (const candidate of buildLookupKeys(rawObjectKey)) {
      const localPath = path.join(uploadsDir, candidate);
      if (!fs.existsSync(localPath)) {
        continue;
      }
      const root = fs.realpathSync(uploadsDir);
      const resolved = fs.realpathSync(localPath);
      const relative = path.relative(root, resolved);
      if (relative.startsWith("..") || path.isAbsolute(relative)) {
        return res.sendStatus(403);
      }
      if (!fs.statSync(resolved).isFile()) {
        continue;
      }
      const relativeKey = relative.split(path.sep).join("/").normalize("NFC");
      if (!(await runGuards(guards, req, res, relativeKey))) {
        return;
      }
      return res.sendFile(resolved);
    }

    const { minioClient, bucketName: activeBucket } = getStorage();
    try {
      const { stat, objectKey: resolvedKey } = await resolveMinioObject(
        minioClient,
        activeBucket,
        rawObjectKey,
      );
      const size = Number(stat.size);
      res.setHeader("Accept-Ranges", "bytes");
      const contentType = stat?.metaData?.["content-type"] || stat?.metaData?.["Content-Type"];
      if (contentType) {
        res.setHeader("Content-Type", contentType);
      }

      if (req.headers.range) {
        const range = parseSingleByteRange(req.headers.range, size);
        if (!range) {
          res.setHeader("Content-Range", `bytes */${size}`);
          return res.sendStatus(416);
        }
        if (req.method === "HEAD") {
          res.status(206);
          res.setHeader("Content-Range", `bytes ${range.start}-${range.end}/${size}`);
          res.setHeader("Content-Length", range.length);
          return res.end();
        }
        const dataStream = await minioClient.getPartialObject(
          activeBucket,
          resolvedKey,
          range.start,
          range.length,
        );
        res.status(206);
        res.setHeader("Content-Range", `bytes ${range.start}-${range.end}/${size}`);
        res.setHeader("Content-Length", range.length);
        dataStream.on("error", (streamErr) => {
          console.error("MinIO stream error:", streamErr);
          if (!res.headersSent) {
            res.status(500).send("Error retrieving file");
          } else {
            res.destroy(streamErr);
          }
        });
        res.on("close", () => {
          if (!res.writableEnded && typeof dataStream.destroy === "function") {
            dataStream.destroy();
          }
        });
        return dataStream.pipe(res);
      }

      if (req.method === "HEAD") {
        if (Number.isFinite(size) && size >= 0) {
          res.setHeader("Content-Length", size);
        }
        return res.status(200).end();
      }
      const dataStream = await minioClient.getObject(activeBucket, resolvedKey);
      if (Number.isFinite(size) && size >= 0) {
        res.setHeader("Content-Length", size);
      }
      dataStream.on("error", (streamErr) => {
        console.error("MinIO stream error:", streamErr);
        if (!res.headersSent) {
          res.status(500).send("Error retrieving file");
        } else {
          res.destroy(streamErr);
        }
      });
      res.on("close", () => {
        if (!res.writableEnded && typeof dataStream.destroy === "function") {
          dataStream.destroy();
        }
      });
      return dataStream.pipe(res);
    } catch (err) {
      if (isNotFoundError(err)) {
        return res.status(404).send("File not found");
      }
      console.error("MinIO retrieval error:", err);
      return res.status(500).send("Error retrieving file");
    }
  };

  router.get(/^\/uploads\/(.+)/, async (req, res) => {
    return streamUploadedObject(req, res, req.params[0]);
  });

  router.get(/^\/upload\/([^/]+)\/(.+)/, async (req, res) => {
    const reqBucket = req.params[0];
    if (reqBucket !== bucketName) {
      return res.status(404).send("Bucket not found");
    }
    return streamUploadedObject(req, res, req.params[1]);
  });

  router.get(new RegExp(`^/${escapeRegExp(bucketName)}/(.+)`), async (req, res) => {
    return streamUploadedObject(req, res, req.params[0]);
  });

  return router;
}

module.exports = {
  createUploadProxyRouter,
};

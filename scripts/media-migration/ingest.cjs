'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const {
  DEFAULT_BUCKET,
  normalizeObjectKey,
  detectContentType,
} = require('./urlRules.cjs');

const JUNK_FILE_NAMES = new Set(['.ds_store', 'thumbs.db', 'desktop.ini']);
const JUNK_DIR_NAMES = new Set(['__macosx']);
const MD5_HEX_RE = /^[a-f0-9]{32}$/;

function isJunkEntry(name, isDirectory) {
  const lower = name.toLowerCase();
  if (isDirectory) {
    return JUNK_DIR_NAMES.has(lower);
  }
  return JUNK_FILE_NAMES.has(lower) || name.startsWith('._');
}

function parseSourceSpec(rawSpec) {
  const spec = String(rawSpec || '').trim();
  if (!spec) {
    throw new Error('Source specification must not be empty');
  }

  const eqIdx = spec.indexOf('=');
  if (eqIdx > 0) {
    const maybePrefix = spec.slice(0, eqIdx);
    const maybeDir = spec.slice(eqIdx + 1);
    if (!maybePrefix.includes(':') && !maybePrefix.includes('\\') && maybeDir.length > 0) {
      return {
        prefix: normalizeObjectKey(maybePrefix),
        dir: path.resolve(maybeDir),
      };
    }
  }

  return {
    prefix: '',
    dir: path.resolve(spec),
  };
}

function hashFile(filePath) {
  return new Promise((resolve, reject) => {
    const md5 = crypto.createHash('md5');
    const sha256 = crypto.createHash('sha256');
    let size = 0;
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => {
      size += chunk.length;
      md5.update(chunk);
      sha256.update(chunk);
    });
    stream.on('error', reject);
    stream.on('end', () => {
      resolve({
        size,
        md5: md5.digest('hex'),
        sha256: sha256.digest('hex'),
      });
    });
  });
}

function walkDirectory(rootDir, currentDir, relParts, collected, skippedJunk) {
  const entries = fs.readdirSync(currentDir, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name));

  for (const entry of entries) {
    const fullPath = path.join(currentDir, entry.name);
    if (entry.name === '.minio.sys' || (!entry.isDirectory() && entry.name === 'xl.meta')) {
      throw new Error(
        `Source directory "${rootDir}" appears to contain raw MinIO XL storage (${entry.name}); pass plain media folders instead`,
      );
    }

    if (entry.isSymbolicLink()) {
      throw new Error(`Symlink is not allowed in source media directory: ${fullPath}`);
    }

    if (entry.isDirectory()) {
      if (isJunkEntry(entry.name, true)) {
        skippedJunk.push(fullPath);
        continue;
      }
      walkDirectory(rootDir, fullPath, [...relParts, entry.name], collected, skippedJunk);
      continue;
    }

    if (entry.isFile()) {
      if (isJunkEntry(entry.name, false)) {
        skippedJunk.push(fullPath);
        continue;
      }
      collected.push({
        localPath: fullPath,
        relativeSegments: [...relParts, entry.name],
      });
    }
  }
}

async function scanSourceDirectories(sourceSpecs) {
  const filesByKey = new Map();
  const collidedKeys = new Map();
  const duplicateIdentical = [];
  const skippedJunk = [];

  for (const spec of sourceSpecs) {
    const normalizedSpec = typeof spec === 'string' ? parseSourceSpec(spec) : spec;
    const rootDir = path.resolve(normalizedSpec.dir);
    let stat;
    try {
      stat = fs.statSync(rootDir);
    } catch {
      throw new Error(`Source directory does not exist: ${rootDir}`);
    }
    if (!stat.isDirectory()) {
      throw new Error(`Source path is not a directory: ${rootDir}`);
    }

    const rawFiles = [];
    walkDirectory(rootDir, rootDir, [], rawFiles, skippedJunk);

    for (const rawFile of rawFiles) {
      const keyParts = normalizedSpec.prefix
        ? [normalizedSpec.prefix, ...rawFile.relativeSegments]
        : rawFile.relativeSegments;
      const objectKey = normalizeObjectKey(keyParts.join('/'));
      const hashes = await hashFile(rawFile.localPath);
      const item = {
        objectKey,
        localPath: rawFile.localPath,
        contentType: detectContentType(objectKey),
        size: hashes.size,
        md5: hashes.md5,
        sha256: hashes.sha256,
      };

      if (collidedKeys.has(objectKey)) {
        collidedKeys.get(objectKey).candidates.push({
          localPath: item.localPath,
          size: item.size,
          sha256: item.sha256,
        });
        continue;
      }

      if (filesByKey.has(objectKey)) {
        const prev = filesByKey.get(objectKey);
        if (prev.sha256 === item.sha256 && prev.size === item.size) {
          duplicateIdentical.push({
            objectKey,
            keptPath: prev.localPath,
            duplicatePath: item.localPath,
            sha256: item.sha256,
          });
          continue;
        }

        filesByKey.delete(objectKey);
        collidedKeys.set(objectKey, {
          objectKey,
          candidates: [
            { localPath: prev.localPath, size: prev.size, sha256: prev.sha256 },
            { localPath: item.localPath, size: item.size, sha256: item.sha256 },
          ],
        });
        continue;
      }

      filesByKey.set(objectKey, item);
    }
  }

  return {
    files: [...filesByKey.values()].sort((a, b) => a.objectKey.localeCompare(b.objectKey)),
    sourceCollisions: [...collidedKeys.values()].sort((a, b) => a.objectKey.localeCompare(b.objectKey)),
    duplicateIdentical,
    skippedJunk,
  };
}

function cleanEtag(etag) {
  return String(etag || '').replace(/^"|"$/g, '').trim().toLowerCase();
}

async function compareWithRemoteObject(storage, bucketName, file, remoteObj) {
  if (Number(remoteObj.size) !== file.size) {
    return {
      identical: false,
      reason: `Size mismatch (local=${file.size}, remote=${remoteObj.size})`,
    };
  }

  const normalizedEtag = cleanEtag(remoteObj.etag);
  if (MD5_HEX_RE.test(normalizedEtag)) {
    if (normalizedEtag === file.md5) {
      return { identical: true };
    }
    return {
      identical: false,
      reason: `MD5/ETag mismatch (local=${file.md5}, remote=${normalizedEtag})`,
    };
  }

  const remoteSha256 = await storage.getObjectSha256(bucketName, file.objectKey);
  if (remoteSha256 === file.sha256) {
    return { identical: true };
  }
  return {
    identical: false,
    reason: `SHA-256 mismatch (local=${file.sha256}, remote=${remoteSha256})`,
  };
}

async function ingestMedia({
  sources = [],
  storage,
  bucketName = DEFAULT_BUCKET,
  apply = false,
}) {
  if (!storage) {
    throw new Error('Storage adapter is required for media ingestion');
  }

  const scan = await scanSourceDirectories(sources);
  const existingList = await storage.listObjects(bucketName);
  const existingByKey = new Map();
  const nonNfcBucketKeys = [];

  for (const obj of existingList) {
    existingByKey.set(obj.key, obj);
    if (obj.key !== obj.key.normalize('NFC')) {
      nonNfcBucketKeys.push(obj.key);
    }
  }

  const alreadyPresent = [];
  const toUpload = [];
  const uploaded = [];
  const conflicts = [];

  for (const file of scan.files) {
    const existing = existingByKey.get(file.objectKey);
    if (existing) {
      const cmp = await compareWithRemoteObject(storage, bucketName, file, existing);
      if (cmp.identical) {
        alreadyPresent.push({
          objectKey: file.objectKey,
          size: file.size,
          contentType: file.contentType,
        });
      } else {
        conflicts.push({
          objectKey: file.objectKey,
          localPath: file.localPath,
          localSize: file.size,
          localSha256: file.sha256,
          remoteSize: existing.size,
          remoteEtag: existing.etag,
          reason: cmp.reason,
        });
      }
      continue;
    }

    const planEntry = {
      objectKey: file.objectKey,
      localPath: file.localPath,
      size: file.size,
      sha256: file.sha256,
      contentType: file.contentType,
    };
    toUpload.push(planEntry);

    if (apply) {
      await storage.putFile(bucketName, file.objectKey, file.localPath, {
        contentType: file.contentType,
        size: file.size,
      });
      uploaded.push(planEntry);
    }
  }

  const collidedFileCount = scan.sourceCollisions.reduce(
    (sum, collision) => sum + collision.candidates.length,
    0,
  );

  return {
    mode: apply ? 'apply' : 'dry-run',
    bucketName,
    summary: {
      scannedFiles: scan.files.length + collidedFileCount + scan.duplicateIdentical.length,
      alreadyPresent: alreadyPresent.length,
      toUpload: toUpload.length,
      uploaded: uploaded.length,
      conflicts: conflicts.length,
      sourceCollisions: scan.sourceCollisions.length,
      duplicateIdentical: scan.duplicateIdentical.length,
      skippedJunk: scan.skippedJunk.length,
      nonNfcBucketKeys: nonNfcBucketKeys.length,
    },
    toUpload,
    uploaded,
    conflicts,
    sourceCollisions: scan.sourceCollisions,
    duplicateIdentical: scan.duplicateIdentical,
    skippedJunk: scan.skippedJunk,
    nonNfcBucketKeys,
  };
}

module.exports = {
  parseSourceSpec,
  scanSourceDirectories,
  ingestMedia,
};

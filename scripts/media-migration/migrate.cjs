'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { DEFAULT_BUCKET, parseLegacyMediaUrl } = require('./urlRules.cjs');
const { LEGACY_MEDIA_TABLES } = require('./tables.cjs');

const IDENTIFIER_RE = /^[a-zA-Z0-9_]+$/;
const SHA256_RE = /^[a-f0-9]{64}$/i;

function assertSafeIdentifier(identifier) {
  if (!IDENTIFIER_RE.test(identifier)) {
    throw new Error(`Unsafe SQL identifier: ${identifier}`);
  }
  return `\`${identifier}\``;
}

function hashFileSync(filePath) {
  const hash = crypto.createHash('sha256');
  const buffer = Buffer.allocUnsafe(65536);
  const fd = fs.openSync(filePath, 'r');
  try {
    let bytesRead;
    while ((bytesRead = fs.readSync(fd, buffer, 0, buffer.length, null)) > 0) {
      hash.update(buffer.subarray(0, bytesRead));
    }
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest('hex');
}

function validateBackupGuard({ backupFile, backupSha256 } = {}) {
  if (!backupFile || String(backupFile).trim() === '') {
    throw new Error(
      'Pre-migration database backup guard failed: --backup-file <path> is required in apply mode',
    );
  }

  const resolvedPath = path.resolve(String(backupFile));
  let stat;
  try {
    stat = fs.statSync(resolvedPath);
  } catch {
    throw new Error(`Pre-migration database backup file does not exist: ${resolvedPath}`);
  }

  if (!stat.isFile()) {
    throw new Error(`Pre-migration database backup path is not a regular file: ${resolvedPath}`);
  }

  if (stat.size <= 0) {
    throw new Error(`Pre-migration database backup file is empty (0 bytes): ${resolvedPath}`);
  }

  const actualSha256 = hashFileSync(resolvedPath);
  if (backupSha256 !== undefined && backupSha256 !== null && String(backupSha256).trim() !== '') {
    const expected = String(backupSha256).trim().toLowerCase();
    if (!SHA256_RE.test(expected)) {
      throw new Error(`Invalid --backup-sha256 value: expected 64 hex characters`);
    }
    if (actualSha256 !== expected) {
      throw new Error(
        `Pre-migration database backup checksum mismatch (expected=${expected}, actual=${actualSha256})`,
      );
    }
  }

  return {
    path: resolvedPath,
    size: stat.size,
    sha256: actualSha256,
  };
}

async function migrateDatabaseMedia({
  db,
  storage,
  bucketName = DEFAULT_BUCKET,
  apply = false,
  backupFile,
  backupSha256,
  tables = LEGACY_MEDIA_TABLES,
  pendingUploadKeys = null,
}) {
  if (!db) {
    throw new Error('Database connection is required for media migration');
  }
  if (!storage) {
    throw new Error('Storage adapter is required for media migration');
  }

  let backup = null;
  if (apply) {
    backup = validateBackupGuard({ backupFile, backupSha256 });
  }

  const bucketObjects = await storage.listObjects(bucketName);
  const presentKeys = new Set();
  const nonNfcBucketKeys = [];
  for (const obj of bucketObjects) {
    presentKeys.add(obj.key);
    if (obj.key !== obj.key.normalize('NFC')) {
      nonNfcBucketKeys.push(obj.key);
    }
  }

  const byTable = {};
  const plannedUpdates = [];
  const missingMedia = [];
  const invalidLegacy = [];

  let matchedRows = 0;
  let alreadyRelativeRows = 0;
  let missingMediaRows = 0;
  let invalidLegacyRows = 0;
  let nonLegacyRows = 0;
  let scannedRows = 0;

  for (const spec of tables) {
    const safeTable = assertSafeIdentifier(spec.table);
    const safePk = assertSafeIdentifier(spec.primaryKey);
    const safeColumns = spec.columns.map(assertSafeIdentifier);
    const sql = `SELECT ${safePk}, ${safeColumns.join(', ')} FROM ${safeTable} ORDER BY ${safePk} ASC`;
    const [rows] = await db.query(sql);

    const tableStats = {
      rowsScanned: rows.length,
      matchedRows: 0,
      updatedRows: 0,
      alreadyRelativeRows: 0,
      missingMediaRows: 0,
      invalidLegacyRows: 0,
      nonLegacyRows: 0,
    };

    scannedRows += rows.length;

    for (const row of rows) {
      const pkValue = row[spec.primaryKey];
      for (const column of spec.columns) {
        const value = row[column];
        const parsed = parseLegacyMediaUrl(value, { bucketName });

        if (parsed.kind === 'empty') {
          continue;
        }
        if (parsed.kind === 'already_relative') {
          alreadyRelativeRows += 1;
          tableStats.alreadyRelativeRows += 1;
          continue;
        }
        if (parsed.kind === 'non_legacy') {
          nonLegacyRows += 1;
          tableStats.nonLegacyRows += 1;
          continue;
        }
        if (parsed.kind === 'invalid_legacy') {
          invalidLegacyRows += 1;
          tableStats.invalidLegacyRows += 1;
          invalidLegacy.push({
            table: spec.table,
            primaryKeyColumn: spec.primaryKey,
            primaryKey: pkValue,
            column,
            originalUrl: parsed.originalUrl,
            reason: parsed.reason,
          });
          continue;
        }

        if (presentKeys.has(parsed.objectKey)) {
          plannedUpdates.push({
            table: spec.table,
            primaryKeyColumn: spec.primaryKey,
            primaryKey: pkValue,
            column,
            originalUrl: parsed.originalUrl,
            expectedObjectKey: parsed.objectKey,
            targetUrl: parsed.targetUrl,
          });
        } else {
          missingMediaRows += 1;
          tableStats.missingMediaRows += 1;
          const missingEntry = {
            table: spec.table,
            primaryKeyColumn: spec.primaryKey,
            primaryKey: pkValue,
            column,
            originalUrl: parsed.originalUrl,
            expectedObjectKey: parsed.objectKey,
            targetUrl: parsed.targetUrl,
          };
          if (pendingUploadKeys) {
            missingEntry.availableInSource = pendingUploadKeys.has(parsed.objectKey);
          }
          missingMedia.push(missingEntry);
        }
      }
    }

    byTable[spec.table] = tableStats;
  }

  let verifiedUpdates = plannedUpdates;
  if (apply && plannedUpdates.length > 0) {
    const existenceCache = new Map();
    const stillPresent = [];

    for (const item of plannedUpdates) {
      let exists = existenceCache.get(item.expectedObjectKey);
      if (exists === undefined) {
        exists = await storage.objectExists(bucketName, item.expectedObjectKey);
        existenceCache.set(item.expectedObjectKey, exists);
      }

      if (exists) {
        stillPresent.push(item);
      } else {
        missingMediaRows += 1;
        byTable[item.table].missingMediaRows += 1;
        missingMedia.push(item);
      }
    }
    verifiedUpdates = stillPresent;
  }

  for (const item of verifiedUpdates) {
    matchedRows += 1;
    byTable[item.table].matchedRows += 1;
  }

  let updatedRows = 0;
  if (apply && verifiedUpdates.length > 0) {
    await db.beginTransaction();
    try {
      for (const item of verifiedUpdates) {
        const sql = `UPDATE ${assertSafeIdentifier(item.table)} SET ${assertSafeIdentifier(item.column)} = ? WHERE ${assertSafeIdentifier(item.primaryKeyColumn)} = ? AND ${assertSafeIdentifier(item.column)} = ?`;
        const [result] = await db.execute(sql, [
          item.targetUrl,
          item.primaryKey,
          item.originalUrl,
        ]);
        if (result.affectedRows !== 1) {
          throw new Error(
            `Concurrent row modification detected for ${item.table}.${item.column} (${item.primaryKeyColumn}=${item.primaryKey}); rolling back`,
          );
        }
        updatedRows += 1;
        byTable[item.table].updatedRows += 1;
      }
      await db.commit();
    } catch (error) {
      await db.rollback();
      throw error;
    }
  }

  return {
    mode: apply ? 'apply' : 'dry-run',
    bucketName,
    backup,
    summary: {
      tablesScanned: tables.length,
      rowsScanned: scannedRows,
      matchedRows,
      updatedRows,
      alreadyRelativeRows,
      missingMediaRows,
      invalidLegacyRows,
      nonLegacyRows,
      nonNfcBucketKeys: nonNfcBucketKeys.length,
    },
    byTable,
    updates: verifiedUpdates,
    missingMedia,
    invalidLegacy,
    nonNfcBucketKeys,
  };
}

module.exports = {
  validateBackupGuard,
  migrateDatabaseMedia,
};

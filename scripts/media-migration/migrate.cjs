'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { DEFAULT_BUCKET, parseLegacyMediaUrl } = require('./urlRules.cjs');
const { LEGACY_MEDIA_TABLES } = require('./tables.cjs');
const { indexBucketObjects } = require('./storage.cjs');

const IDENTIFIER_RE = /^[a-zA-Z0-9_]+$/;
const SHA256_RE = /^[a-f0-9]{64}$/i;
const SQL_DUMP_MARKER_RE =
  /(?:--\s*(?:MySQL|MariaDB)\s+dump|\/\*!\d{5}\s|CREATE\s+TABLE|INSERT\s+INTO|DROP\s+TABLE|LOCK\s+TABLES|SET\s+NAMES|BEGIN\s*;)/i;

function assertSafeIdentifier(identifier) {
  if (!IDENTIFIER_RE.test(identifier)) {
    throw new Error(`Unsafe SQL identifier: ${identifier}`);
  }
  return `\`${identifier}\``;
}

function inspectAndHashBackupSync(filePath) {
  const hash = crypto.createHash('sha256');
  const buffer = Buffer.allocUnsafe(65536);
  const fd = fs.openSync(filePath, 'r');
  let headerSlice = Buffer.alloc(0);
  try {
    let bytesRead;
    while ((bytesRead = fs.readSync(fd, buffer, 0, buffer.length, null)) > 0) {
      const chunk = buffer.subarray(0, bytesRead);
      hash.update(chunk);
      if (headerSlice.length < 4096) {
        const needed = 4096 - headerSlice.length;
        headerSlice = Buffer.concat([headerSlice, Buffer.from(chunk.subarray(0, needed))]);
      }
    }
  } finally {
    fs.closeSync(fd);
  }

  let format = null;
  if (headerSlice.length >= 2 && headerSlice[0] === 0x1f && headerSlice[1] === 0x8b) {
    format = 'gzip';
  } else {
    const headerText = headerSlice.toString('utf8').replace(/^\uFEFF/, '');
    if (SQL_DUMP_MARKER_RE.test(headerText)) {
      format = 'sql';
    }
  }

  return {
    sha256: hash.digest('hex'),
    format,
  };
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

  const { sha256: actualSha256, format } = inspectAndHashBackupSync(resolvedPath);
  if (!format) {
    throw new Error(
      `Pre-migration database backup file does not look like a SQL dump or gzipped SQL dump: ${resolvedPath}`,
    );
  }

  if (backupSha256 !== undefined && backupSha256 !== null && String(backupSha256).trim() !== '') {
    const expected = String(backupSha256).trim().toLowerCase();
    if (!SHA256_RE.test(expected)) {
      throw new Error('Invalid --backup-sha256 value: expected 64 hex characters');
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
    format,
  };
}

function buildCellRecord(spec, primaryKey, column, parsed, extra = {}) {
  const base = {
    table: spec.table,
    primaryKeyColumn: spec.primaryKey,
    primaryKey,
    column,
    originalUrl: parsed.originalUrl,
    ...extra,
  };
  if (parsed.objectKey !== undefined) {
    base.expectedObjectKey = parsed.objectKey;
  }
  if (parsed.targetUrl !== undefined) {
    base.targetUrl = parsed.targetUrl;
  }
  return base;
}

function createRowCounterState() {
  return {
    matchedRows: new Set(),
    updatedRows: new Set(),
    alreadyRelativeRows: new Set(),
    missingMediaRows: new Set(),
    invalidLegacyRows: new Set(),
    nonLegacyRows: new Set(),
    matchedFields: 0,
    updatedFields: 0,
    alreadyRelativeFields: 0,
    missingMediaFields: 0,
    invalidLegacyFields: 0,
    nonLegacyFields: 0,
  };
}

function serializeCounterState(rowsScanned, state) {
  return {
    rowsScanned,
    matchedRows: state.matchedRows.size,
    matchedFields: state.matchedFields,
    updatedRows: state.updatedRows.size,
    updatedFields: state.updatedFields,
    alreadyRelativeRows: state.alreadyRelativeRows.size,
    alreadyRelativeFields: state.alreadyRelativeFields,
    missingMediaRows: state.missingMediaRows.size,
    missingMediaFields: state.missingMediaFields,
    invalidLegacyRows: state.invalidLegacyRows.size,
    invalidLegacyFields: state.invalidLegacyFields,
    nonLegacyRows: state.nonLegacyRows.size,
    nonLegacyFields: state.nonLegacyFields,
  };
}

async function migrateDatabaseMedia({
  db,
  storage,
  bucketName = DEFAULT_BUCKET,
  apply = false,
  backupFile,
  backupSha256,
  verifiedBackup = null,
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
    backup = verifiedBackup || validateBackupGuard({ backupFile, backupSha256 });
  }

  const bucketObjects = await storage.listObjects(bucketName);
  const { presentKeys, nonNfcBucketKeys } = indexBucketObjects(bucketObjects);

  const tableStates = new Map();
  const tableRowCounts = new Map();
  const totalState = createRowCounterState();
  const plannedUpdates = [];
  const missingMedia = [];
  const invalidLegacy = [];
  let totalRowsScanned = 0;

  for (const spec of tables) {
    const safeTable = assertSafeIdentifier(spec.table);
    const safePk = assertSafeIdentifier(spec.primaryKey);
    const safeColumns = spec.columns.map(assertSafeIdentifier);
    const sql = `SELECT ${safePk}, ${safeColumns.join(', ')} FROM ${safeTable} ORDER BY ${safePk} ASC`;
    const [rows] = await db.query(sql);

    const tableState = createRowCounterState();
    tableStates.set(spec.table, tableState);
    tableRowCounts.set(spec.table, rows.length);
    totalRowsScanned += rows.length;

    for (const row of rows) {
      const pkValue = row[spec.primaryKey];
      const rowKey = `${spec.table}:${pkValue}`;

      for (const column of spec.columns) {
        const parsed = parseLegacyMediaUrl(row[column], { bucketName });
        switch (parsed.kind) {
          case 'empty':
            break;
          case 'already_relative':
            totalState.alreadyRelativeRows.add(rowKey);
            tableState.alreadyRelativeRows.add(rowKey);
            totalState.alreadyRelativeFields += 1;
            tableState.alreadyRelativeFields += 1;
            break;
          case 'non_legacy':
            totalState.nonLegacyRows.add(rowKey);
            tableState.nonLegacyRows.add(rowKey);
            totalState.nonLegacyFields += 1;
            tableState.nonLegacyFields += 1;
            break;
          case 'invalid_legacy':
            totalState.invalidLegacyRows.add(rowKey);
            tableState.invalidLegacyRows.add(rowKey);
            totalState.invalidLegacyFields += 1;
            tableState.invalidLegacyFields += 1;
            invalidLegacy.push(
              buildCellRecord(spec, pkValue, column, parsed, { reason: parsed.reason }),
            );
            break;
          case 'legacy':
            if (presentKeys.has(parsed.objectKey)) {
              plannedUpdates.push(buildCellRecord(spec, pkValue, column, parsed));
            } else {
              totalState.missingMediaRows.add(rowKey);
              tableState.missingMediaRows.add(rowKey);
              totalState.missingMediaFields += 1;
              tableState.missingMediaFields += 1;
              const extra = pendingUploadKeys
                ? { availableInSource: pendingUploadKeys.has(parsed.objectKey) }
                : {};
              missingMedia.push(buildCellRecord(spec, pkValue, column, parsed, extra));
            }
            break;
          default:
            throw new Error(`Unexpected legacy URL classification: ${parsed.kind}`);
        }
      }
    }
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
        const rowKey = `${item.table}:${item.primaryKey}`;
        totalState.missingMediaRows.add(rowKey);
        tableStates.get(item.table).missingMediaRows.add(rowKey);
        totalState.missingMediaFields += 1;
        tableStates.get(item.table).missingMediaFields += 1;
        missingMedia.push(item);
      }
    }
    verifiedUpdates = stillPresent;
  }

  for (const item of verifiedUpdates) {
    const rowKey = `${item.table}:${item.primaryKey}`;
    totalState.matchedRows.add(rowKey);
    tableStates.get(item.table).matchedRows.add(rowKey);
    totalState.matchedFields += 1;
    tableStates.get(item.table).matchedFields += 1;
  }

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
        const rowKey = `${item.table}:${item.primaryKey}`;
        totalState.updatedRows.add(rowKey);
        tableStates.get(item.table).updatedRows.add(rowKey);
        totalState.updatedFields += 1;
        tableStates.get(item.table).updatedFields += 1;
      }
      await db.commit();
    } catch (error) {
      await db.rollback();
      throw error;
    }
  }

  const byTable = {};
  for (const spec of tables) {
    byTable[spec.table] = serializeCounterState(
      tableRowCounts.get(spec.table),
      tableStates.get(spec.table),
    );
  }

  return {
    mode: apply ? 'apply' : 'dry-run',
    bucketName,
    backup,
    summary: {
      tablesScanned: tables.length,
      ...serializeCounterState(totalRowsScanned, totalState),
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

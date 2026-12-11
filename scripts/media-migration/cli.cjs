#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { DEFAULT_BUCKET } = require('./urlRules.cjs');
const { requireBackendDep, createMinioStorage } = require('./storage.cjs');
const { parseSourceSpec, ingestMedia } = require('./ingest.cjs');
const { validateBackupGuard, migrateDatabaseMedia } = require('./migrate.cjs');

const HELP_TEXT = `Usage:
  node scripts/media-migration/cli.cjs [dry-run|apply|ingest|migrate] [options]

Commands:
  dry-run (default)   Audit source directories (if --source given) and all 12 DB tables without modifying MinIO or MySQL.
  apply               Upload missing source files (if --source given) and migrate verified-present DB URLs (requires --backup-file).
  ingest              Inspect/upload plain media directories into MinIO only (default dry-run; pass --apply to upload).
  migrate             Inspect/migrate the 12 MySQL media tables against MinIO only (default dry-run; pass --apply --backup-file <path>).

Options:
  --source <dir|prefix=dir>   Plain media folder to ingest (repeatable).
  --apply                     Enable write mode for ingest/migrate commands.
  --dry-run                   Explicit read-only mode (default).
  --backup-file <path>        Required pre-migration SQL backup file for DB apply.
  --backup-sha256 <hex>       Optional expected SHA-256 checksum for --backup-file.
  --db-url <mysql://...>      Explicit MySQL connection URL (or env MEDIA_MIGRATION_DB_URL).
  --bucket <name>             Target public MinIO bucket (default: MINIO_BUCKET_NAME or "vietsign").
  --minio-endpoint <host>     MinIO endpoint (default: MINIO_ENDPOINT or "localhost").
  --minio-port <port>         MinIO port (default: MINIO_PORT or 9000).
  --minio-use-ssl <bool>      Use HTTPS for MinIO ("true" / "false", default: MINIO_USE_SSL or false).
  --minio-access-key <key>    MinIO access key (default: MINIO_ACCESS_KEY).
  --minio-secret-key <secret> MinIO secret key (default: MINIO_SECRET_KEY).
  --report <path>             Write full JSON audit report to file.
  --missing-report <path>     Write JSON missing-media report to file.
  --help, -h                  Show this help text.
`;

const COMMANDS = new Set(['dry-run', 'apply', 'ingest', 'migrate', 'help']);

const VALUE_OPTIONS = new Set([
  '--source',
  '--backup-file',
  '--backup-sha256',
  '--db-url',
  '--bucket',
  '--minio-endpoint',
  '--minio-port',
  '--minio-use-ssl',
  '--minio-access-key',
  '--minio-secret-key',
  '--report',
  '--missing-report',
]);

function parseCliArgs(argv = []) {
  const args = [...argv];
  let command = 'dry-run';

  if (args.length > 0 && (args[0] === '--help' || args[0] === '-h')) {
    return { command: 'help' };
  }

  if (args.length > 0 && !args[0].startsWith('-')) {
    command = args.shift();
    if (!COMMANDS.has(command)) {
      throw new Error(`Unknown command: ${command}. Use --help for usage.`);
    }
  }

  const parsed = {
    command,
    apply: command === 'apply',
    dryRunFlag: false,
    applyFlag: false,
    sources: [],
    backupFile: undefined,
    backupSha256: undefined,
    dbUrl: undefined,
    bucket: undefined,
    minioEndpoint: undefined,
    minioPort: undefined,
    minioUseSsl: undefined,
    minioAccessKey: undefined,
    minioSecretKey: undefined,
    reportPath: undefined,
    missingReportPath: undefined,
  };

  for (let i = 0; i < args.length; i += 1) {
    const token = args[i];
    if (token === '--help' || token === '-h') {
      return { command: 'help' };
    }
    if (token === '--apply') {
      parsed.applyFlag = true;
      continue;
    }
    if (token === '--dry-run') {
      parsed.dryRunFlag = true;
      continue;
    }
    if (!VALUE_OPTIONS.has(token)) {
      throw new Error(`Unknown option: ${token}`);
    }
    const value = args[i + 1];
    if (value === undefined || value.startsWith('--')) {
      throw new Error(`Option ${token} requires a value`);
    }
    i += 1;

    switch (token) {
      case '--source':
        parsed.sources.push(value);
        break;
      case '--backup-file':
        parsed.backupFile = value;
        break;
      case '--backup-sha256':
        parsed.backupSha256 = value;
        break;
      case '--db-url':
        parsed.dbUrl = value;
        break;
      case '--bucket':
        parsed.bucket = value;
        break;
      case '--minio-endpoint':
        parsed.minioEndpoint = value;
        break;
      case '--minio-port':
        parsed.minioPort = value;
        break;
      case '--minio-use-ssl':
        parsed.minioUseSsl = value;
        break;
      case '--minio-access-key':
        parsed.minioAccessKey = value;
        break;
      case '--minio-secret-key':
        parsed.minioSecretKey = value;
        break;
      case '--report':
        parsed.reportPath = value;
        break;
      case '--missing-report':
        parsed.missingReportPath = value;
        break;
      default:
        throw new Error(`Unhandled option: ${token}`);
    }
  }

  if (parsed.applyFlag && parsed.dryRunFlag) {
    throw new Error('Cannot combine --apply and --dry-run');
  }
  if (command === 'apply' && parsed.dryRunFlag) {
    throw new Error('Cannot combine "apply" command with --dry-run');
  }
  if (command === 'dry-run' && parsed.applyFlag) {
    throw new Error('Cannot combine "dry-run" command with --apply');
  }

  if (parsed.applyFlag) {
    parsed.apply = true;
  }

  if (command === 'ingest' && parsed.sources.length === 0) {
    throw new Error('ingest command requires at least one --source <dir|prefix=dir>');
  }

  return parsed;
}

function resolveMinioConfig(parsed, env = process.env) {
  const endPoint = parsed.minioEndpoint || env.MINIO_ENDPOINT || 'localhost';
  const port = Number(parsed.minioPort || env.MINIO_PORT || '9000');
  const rawSsl = parsed.minioUseSsl !== undefined ? parsed.minioUseSsl : env.MINIO_USE_SSL;
  const useSSL = String(rawSsl || 'false').toLowerCase() === 'true';
  const accessKey = parsed.minioAccessKey || env.MINIO_ACCESS_KEY;
  const secretKey = parsed.minioSecretKey || env.MINIO_SECRET_KEY;
  const bucketName = parsed.bucket || env.MINIO_BUCKET_NAME || DEFAULT_BUCKET;

  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new Error(`Invalid MinIO port: ${parsed.minioPort || env.MINIO_PORT}`);
  }
  if (!accessKey || !secretKey) {
    throw new Error(
      'MinIO credentials are required (--minio-access-key/--minio-secret-key or MINIO_ACCESS_KEY/MINIO_SECRET_KEY)',
    );
  }

  return { endPoint, port, useSSL, accessKey, secretKey, bucketName };
}

function resolveDbConnectionOptions(parsed, env = process.env) {
  const rawUrl = parsed.dbUrl || env.MEDIA_MIGRATION_DB_URL;
  if (rawUrl) {
    const url = new URL(rawUrl);
    if (url.protocol !== 'mysql:' || !url.hostname || url.pathname.length < 2) {
      throw new Error('Expected an explicit mysql://host:port/database URL');
    }
    return {
      host: url.hostname,
      port: Number(url.port || '3306'),
      user: decodeURIComponent(url.username),
      password: decodeURIComponent(url.password),
      database: decodeURIComponent(url.pathname.slice(1)),
      charset: 'utf8mb4',
      timezone: 'Z',
      multipleStatements: false,
    };
  }

  if (env.DB_HOST && env.DB_USER && env.DB_NAME) {
    return {
      host: env.DB_HOST,
      port: Number(env.DB_PORT || '3306'),
      user: env.DB_USER,
      password: env.DB_PASSWORD || '',
      database: env.DB_NAME,
      charset: 'utf8mb4',
      timezone: 'Z',
      multipleStatements: false,
    };
  }

  throw new Error(
    'MySQL connection configuration is required (--db-url, MEDIA_MIGRATION_DB_URL, or DB_HOST/DB_USER/DB_NAME)',
  );
}

function writeJsonFile(filePath, data) {
  const resolved = path.resolve(filePath);
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  fs.writeFileSync(resolved, `${JSON.stringify(data, null, 2)}\n`, { mode: 0o600 });
  return resolved;
}

function redactSecrets(message) {
  return String(message || '').replace(/mysql:\/\/\S+/gi, '[redacted mysql URL]');
}

async function runCli(argv = process.argv.slice(2), env = process.env) {
  const parsed = parseCliArgs(argv);
  if (parsed.command === 'help') {
    process.stdout.write(HELP_TEXT);
    return { command: 'help' };
  }

  const runIngest =
    parsed.command === 'ingest' ||
    ((parsed.command === 'dry-run' || parsed.command === 'apply') && parsed.sources.length > 0);
  const runMigrate = parsed.command !== 'ingest';

  // Fail fast on backup guard BEFORE uploading or touching MySQL in apply mode.
  if (runMigrate && parsed.apply) {
    validateBackupGuard({
      backupFile: parsed.backupFile,
      backupSha256: parsed.backupSha256,
    });
  }

  const minioConfig = resolveMinioConfig(parsed, env);
  const storage = createMinioStorage(minioConfig);

  const report = {
    command: parsed.command,
    mode: parsed.apply ? 'apply' : 'dry-run',
    bucketName: minioConfig.bucketName,
    generatedAt: new Date().toISOString(),
  };

  let pendingUploadKeys = null;
  if (runIngest) {
    const sourceSpecs = parsed.sources.map(parseSourceSpec);
    report.ingest = await ingestMedia({
      sources: sourceSpecs,
      storage,
      bucketName: minioConfig.bucketName,
      apply: parsed.apply,
    });
    if (!parsed.apply) {
      pendingUploadKeys = new Set(report.ingest.toUpload.map((item) => item.objectKey));
    }
  }

  if (runMigrate) {
    const dbOptions = resolveDbConnectionOptions(parsed, env);
    const mysql = requireBackendDep('mysql2/promise');
    const db = await mysql.createConnection(dbOptions);
    try {
      report.migration = await migrateDatabaseMedia({
        db,
        storage,
        bucketName: minioConfig.bucketName,
        apply: parsed.apply,
        backupFile: parsed.backupFile,
        backupSha256: parsed.backupSha256,
        pendingUploadKeys,
      });
    } finally {
      await db.end();
    }
  }

  if (parsed.reportPath) {
    writeJsonFile(parsed.reportPath, report);
  }
  if (parsed.missingReportPath && report.migration) {
    writeJsonFile(parsed.missingReportPath, {
      mode: report.mode,
      bucketName: report.bucketName,
      generatedAt: report.generatedAt,
      missingCount: report.migration.missingMedia.length,
      missingMedia: report.migration.missingMedia,
    });
  }

  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  return report;
}

if (require.main === module) {
  runCli().catch((error) => {
    process.stderr.write(`${redactSecrets(error.message)}\n`);
    process.exitCode = 1;
  });
}

module.exports = {
  HELP_TEXT,
  parseCliArgs,
  resolveMinioConfig,
  resolveDbConnectionOptions,
  redactSecrets,
  runCli,
};

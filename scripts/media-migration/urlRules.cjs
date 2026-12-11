'use strict';

const path = require('node:path');

const DEFAULT_BUCKET = 'vietsign';
const RAW_HTTP_URL_RE = /^(https?):\/\/([^/?#]+)(\/[^?#]*)?(\?[^#]*)?(#.*)?$/i;

const CONTENT_TYPES = Object.freeze({
  '.mp4': 'video/mp4',
  '.m4v': 'video/x-m4v',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.avi': 'video/x-msvideo',
  '.mkv': 'video/x-matroska',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.bmp': 'image/bmp',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.pdf': 'application/pdf',
  '.ppt': 'application/vnd.ms-powerpoint',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.json': 'application/json',
  '.txt': 'text/plain; charset=utf-8',
});

function encodeRelativeUploadUrl(objectKey) {
  return `/uploads/${objectKey.split('/').map((segment) => encodeURIComponent(segment)).join('/')}`;
}

function normalizeObjectKey(rawKey) {
  const segments = String(rawKey)
    .split('/')
    .filter((segment) => segment.length > 0)
    .map((segment) => segment.normalize('NFC'));

  if (segments.length === 0) {
    throw new Error('Object key must not be empty');
  }

  for (const segment of segments) {
    if (segment === '.' || segment === '..' || segment.includes('\0') || segment.includes('\\')) {
      throw new Error(`Unsafe object key segment: ${segment}`);
    }
  }

  return segments.join('/');
}

function decodeAndBuildLegacyResult(rawUrl, encodedSegments, sourcePattern) {
  if (encodedSegments.length === 0) {
    return {
      kind: 'invalid_legacy',
      originalUrl: rawUrl,
      sourcePattern,
      reason: 'Legacy URL has no object key segments',
    };
  }

  const decodedSegments = [];
  for (const segment of encodedSegments) {
    if (segment === '.' || segment === '..' || segment.includes('\\')) {
      return {
        kind: 'invalid_legacy',
        originalUrl: rawUrl,
        sourcePattern,
        reason: `Unsafe raw path segment: ${segment}`,
      };
    }

    let decoded;
    try {
      decoded = decodeURIComponent(segment);
    } catch {
      return {
        kind: 'invalid_legacy',
        originalUrl: rawUrl,
        sourcePattern,
        reason: `Malformed percent-encoding in segment: ${segment}`,
      };
    }

    if (decoded.includes('/')) {
      return {
        kind: 'invalid_legacy',
        originalUrl: rawUrl,
        sourcePattern,
        reason: `Encoded path separator not allowed in segment: ${segment}`,
      };
    }
    decodedSegments.push(decoded);
  }

  let objectKey;
  try {
    objectKey = normalizeObjectKey(decodedSegments.join('/'));
  } catch (error) {
    return {
      kind: 'invalid_legacy',
      originalUrl: rawUrl,
      sourcePattern,
      reason: error.message,
    };
  }

  return {
    kind: 'legacy',
    sourcePattern,
    originalUrl: rawUrl,
    objectKey,
    targetUrl: encodeRelativeUploadUrl(objectKey),
  };
}

function parseLegacyMediaUrl(rawUrl, options = {}) {
  const bucketName = options.bucketName || DEFAULT_BUCKET;
  if (rawUrl == null || String(rawUrl).trim() === '') {
    return { kind: 'empty', originalUrl: rawUrl };
  }

  const trimmed = String(rawUrl).trim();
  if (trimmed.startsWith('/uploads/')) {
    return { kind: 'already_relative', originalUrl: rawUrl };
  }

  // Parse raw path BEFORE WHATWG URL dot-segment normalization so traversal like a/%2e%2e/x is caught.
  const rawMatch = trimmed.match(RAW_HTTP_URL_RE);
  if (!rawMatch) {
    return { kind: 'non_legacy', originalUrl: rawUrl };
  }

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { kind: 'non_legacy', originalUrl: rawUrl };
  }

  const protocol = parsed.protocol.toLowerCase();
  const host = parsed.hostname.toLowerCase();
  const rawPathname = rawMatch[3] || '/';
  const rawQuery = rawMatch[4] || '';
  const rawHash = rawMatch[5] || '';
  const pathSegments = rawPathname.split('/').filter((segment) => segment.length > 0);
  const recognizedBuckets = new Set([DEFAULT_BUCKET, bucketName]);

  let sourcePattern = null;
  let keySegments = null;

  if (host === 'wesign.ibme.edu.vn' && pathSegments[0] === 'upload') {
    sourcePattern = 'wesign_upload';
    const rest = pathSegments.slice(1);
    if (rest.length < 2) {
      return {
        kind: 'invalid_legacy',
        originalUrl: rawUrl,
        sourcePattern,
        reason: 'Legacy wesign upload URL must include prefix and filename',
      };
    }
    keySegments = recognizedBuckets.has(rest[0]) ? rest.slice(1) : rest;
  } else if (
    protocol === 'http:' &&
    host === 'localhost' &&
    parsed.port === '8080' &&
    pathSegments[0] === 'upload' &&
    recognizedBuckets.has(pathSegments[1])
  ) {
    sourcePattern = 'localhost_upload_proxy';
    keySegments = pathSegments.slice(2);
  } else if (
    protocol === 'http:' &&
    host === 'localhost' &&
    parsed.port === '9000' &&
    recognizedBuckets.has(pathSegments[0])
  ) {
    sourcePattern = 'localhost_minio_direct';
    keySegments = pathSegments.slice(1);
  }

  if (!sourcePattern) {
    return { kind: 'non_legacy', originalUrl: rawUrl };
  }

  if (rawQuery || rawHash) {
    return {
      kind: 'invalid_legacy',
      originalUrl: rawUrl,
      sourcePattern,
      reason: 'Legacy media URL with query string or fragment cannot be safely rewritten',
    };
  }

  return decodeAndBuildLegacyResult(rawUrl, keySegments, sourcePattern);
}

function detectContentType(filePathOrKey) {
  const ext = path.extname(String(filePathOrKey || '')).toLowerCase();
  return CONTENT_TYPES[ext] || 'application/octet-stream';
}

module.exports = {
  DEFAULT_BUCKET,
  CONTENT_TYPES,
  encodeRelativeUploadUrl,
  normalizeObjectKey,
  parseLegacyMediaUrl,
  detectContentType,
};

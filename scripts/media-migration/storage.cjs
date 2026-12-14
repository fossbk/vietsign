'use strict';

const crypto = require('node:crypto');
const { requireBackendDep } = require('./deps.cjs');

function indexBucketObjects(bucketObjects) {
  const byKey = new Map();
  const presentKeys = new Set();
  const nonNfcBucketKeys = [];

  for (const obj of bucketObjects) {
    byKey.set(obj.key, obj);
    presentKeys.add(obj.key);
    if (obj.key !== obj.key.normalize('NFC')) {
      nonNfcBucketKeys.push(obj.key);
    }
  }

  return { byKey, presentKeys, nonNfcBucketKeys };
}

function createMinioClient(config) {
  const Minio = requireBackendDep('minio');
  return new Minio.Client({
    endPoint: config.endPoint,
    port: Number(config.port),
    useSSL: Boolean(config.useSSL),
    accessKey: config.accessKey,
    secretKey: config.secretKey,
  });
}

function createMinioStorage(clientOrConfig) {
  const client =
    clientOrConfig && typeof clientOrConfig.listObjectsV2 === 'function'
      ? clientOrConfig
      : createMinioClient(clientOrConfig);

  return {
    client,

    async listObjects(bucketName) {
      const exists = await client.bucketExists(bucketName);
      if (!exists) {
        throw new Error(`Target MinIO bucket does not exist: ${bucketName}`);
      }

      return new Promise((resolve, reject) => {
        const results = [];
        const stream = client.listObjectsV2(bucketName, '', true);
        stream.on('data', (obj) => {
          if (obj && typeof obj.name === 'string') {
            results.push({
              key: obj.name,
              size: Number(obj.size || 0),
              etag: obj.etag || '',
            });
          }
        });
        stream.on('error', reject);
        stream.on('end', () => resolve(results));
      });
    },

    async objectExists(bucketName, objectKey) {
      try {
        await client.statObject(bucketName, objectKey);
        return true;
      } catch (err) {
        const code = err && (err.code || err.name);
        if (code === 'NotFound' || code === 'NoSuchKey' || err.statusCode === 404) {
          return false;
        }
        throw err;
      }
    },

    async getObjectSha256(bucketName, objectKey) {
      const stream = await client.getObject(bucketName, objectKey);
      return new Promise((resolve, reject) => {
        const hash = crypto.createHash('sha256');
        stream.on('data', (chunk) => hash.update(chunk));
        stream.on('error', reject);
        stream.on('end', () => resolve(hash.digest('hex')));
      });
    },

    async putFile(bucketName, objectKey, localPath, metadata = {}) {
      const headers = {};
      if (metadata.contentType) {
        headers['Content-Type'] = metadata.contentType;
      }
      await client.fPutObject(bucketName, objectKey, localPath, headers);
    },
  };
}

module.exports = {
  indexBucketObjects,
  createMinioClient,
  createMinioStorage,
};

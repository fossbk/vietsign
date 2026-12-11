'use strict';

const crypto = require('node:crypto');
const path = require('node:path');

function requireBackendDep(packageName) {
  try {
    return require(packageName);
  } catch (err) {
    if (err.code !== 'MODULE_NOT_FOUND') throw err;
    return require(path.resolve(__dirname, '../../backend/node_modules', packageName));
  }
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
  requireBackendDep,
  createMinioClient,
  createMinioStorage,
};

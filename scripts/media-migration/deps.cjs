'use strict';

const path = require('node:path');

function requireBackendDep(packageName) {
  try {
    return require(packageName);
  } catch (err) {
    if (err.code !== 'MODULE_NOT_FOUND') throw err;
    return require(path.resolve(__dirname, '../../backend/node_modules', packageName));
  }
}

module.exports = {
  requireBackendDep,
};

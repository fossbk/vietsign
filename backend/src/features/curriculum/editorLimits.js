// Keep the existing serialized-JSON UTF-16 length contract, including Vietnamese.
const CONFIG_JSON_MAX_LENGTH = 512000;
// Each UTF-16 code unit needs at most three UTF-8 bytes. Reserve a bounded
// envelope for bindings, reason, version IDs and the server-issued review token.
const EDITOR_JSON_MAX_BYTES = CONFIG_JSON_MAX_LENGTH * 3 + 64 * 1024;
module.exports = { CONFIG_JSON_MAX_LENGTH, EDITOR_JSON_MAX_BYTES };

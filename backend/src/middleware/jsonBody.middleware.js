const express = require('express');
const { EDITOR_JSON_MAX_BYTES } = require('../features/curriculum/editorLimits');

// Mount before any other JSON parser, both in production and browser fixtures.
// Authentication precedes the larger parser; authorization stays in the editor
// service (teachers may review, only administrators may save).
function createJsonBodyMiddleware(authenticate) {
    const router = express.Router();
    const editorParser = express.json({ limit: EDITOR_JSON_MAX_BYTES });
    const editorErrors = (error, req, res, next) => {
        if (error.type === 'entity.too.large') {
            return res.status(413).json({
                success: false,
                code: 'EDITOR_REQUEST_TOO_LARGE',
                message: 'Yêu cầu biên tập quá lớn. Hãy giảm nội dung hoặc ánh xạ học liệu rồi kiểm tra lại.',
                limitBytes: EDITOR_JSON_MAX_BYTES,
            });
        }
        if (error.type === 'entity.parse.failed') {
            return res.status(400).json({ success: false, message: 'Nội dung biên tập không phải JSON hợp lệ.' });
        }
        return next(error);
    };
    router.post([
        '/curriculum/editor/activities/:activityId/review',
        '/curriculum/editor/activities/:activityId/versions',
    ], authenticate, editorParser, editorErrors);
    // Already parsed editor requests pass through. All other routes retain the
    // Express default limit; uploads and URL-encoded requests keep their parsers.
    router.use(express.json());
    return router;
}

module.exports = { createJsonBodyMiddleware };

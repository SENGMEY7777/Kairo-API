'use strict';

const multer = require('multer');

const ALLOWED_MIME_TYPES = new Set([
    'image/jpeg',
    'image/png',
    'image/gif',
    'image/webp',
]);

const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
        fileSize: 5 * 1024 * 1024,
        files: 1,
    },
    fileFilter: (req, file, callback) => {
        if (!ALLOWED_MIME_TYPES.has(file.mimetype)) {
            const error = new Error('Avatar must be a JPEG, PNG, GIF, or WebP image');
            error.code = 'INVALID_AVATAR_FILE';
            error.statusCode = 400;
            return callback(error);
        }
        return callback(null, true);
    },
}).single('avatar');

const parseAvatarUpload = (req, res, next) => {
    upload(req, res, (error) => {
        if (error?.code === 'LIMIT_FILE_SIZE') {
            error.message = 'Avatar file must be 5 MB or smaller';
            error.statusCode = 400;
        }
        if (error?.code === 'LIMIT_UNEXPECTED_FILE') {
            error.message = `Unexpected file field "${error.field || 'unknown'}". Use exactly "avatar".`;
            error.statusCode = 400;
        }
        return next(error);
    });
};

module.exports = parseAvatarUpload;

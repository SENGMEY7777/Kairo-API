'use strict';

const path = require('node:path');
const dotenv = require('dotenv');
const cloudinary = require('cloudinary').v2;

// Load the project root .env without overriding variables supplied by the
// runtime environment (Docker, PM2, CI, or the hosting platform).
dotenv.config({
    path: path.resolve(__dirname, '../.env'),
    override: false,
});

const hasCloudinaryUrl = Boolean(String(process.env.CLOUDINARY_URL || '').trim());
const hasSeparateCredentials = [
    process.env.CLOUDINARY_CLOUD_NAME,
    process.env.CLOUDINARY_API_KEY,
    process.env.CLOUDINARY_API_SECRET,
].every((value) => String(value || '').trim());

if (hasCloudinaryUrl) {
    cloudinary.config({secure: true});
} else if (hasSeparateCredentials) {
    cloudinary.config({
        cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
        api_key: process.env.CLOUDINARY_API_KEY,
        api_secret: process.env.CLOUDINARY_API_SECRET,
        secure: true,
    });
}

const ensureConfigured = () => {
    if (!hasCloudinaryUrl && !hasSeparateCredentials) {
        const error = new Error('Cloudinary is not configured');
        error.code = 'CLOUDINARY_NOT_CONFIGURED';
        error.statusCode = 503;
        throw error;
    }
};

module.exports = {
    cloudinary,
    ensureConfigured,
};

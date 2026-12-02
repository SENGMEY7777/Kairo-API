'use strict';

const cloudinary = require('cloudinary').v2;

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

'use strict';

const {cloudinary, ensureConfigured} = require('../configs/cloudinary');

const uploadAvatar = ({buffer, publicId}) => {
    ensureConfigured();

    return new Promise((resolve, reject) => {
        const uploadStream = cloudinary.uploader.upload_stream({
            folder: 'kairo/developer-avatars',
            public_id: publicId,
            resource_type: 'image',
            overwrite: false,
            invalidate: true,
        }, (error, result) => {
            if (error) {
                error.code = 'CLOUDINARY_UPLOAD_FAILED';
                error.statusCode = 502;
                return reject(error);
            }
            return resolve(result);
        });

        uploadStream.on('error', (error) => {
            error.code = 'CLOUDINARY_UPLOAD_FAILED';
            error.statusCode = 502;
            reject(error);
        });
        uploadStream.end(buffer);
    });
};

const deleteAvatar = async (publicId) => {
    if (!publicId) return { result: 'not_found' };
    ensureConfigured();

    try {
        return await cloudinary.uploader.destroy(publicId, {
            resource_type: 'image',
            type: 'upload',
            invalidate: true,
        });
    } catch (error) {
        error.code = 'CLOUDINARY_DELETE_FAILED';
        error.statusCode = 502;
        throw error;
    }
};

module.exports = {
    deleteAvatar,
    uploadAvatar,
};

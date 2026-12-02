'use strict';

const crypto = require('crypto');
const fs = require('fs/promises');
const path = require('path');

const avatarDirectory = path.resolve(__dirname, '../public/uploads/avatars');
const avatarUrlPrefix = '/uploads/avatars/';

const IMAGE_TYPES = Object.freeze({
    'image/jpeg': { extension: 'jpg', matches: (buffer) => buffer.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])) },
    'image/png': { extension: 'png', matches: (buffer) => buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
    'image/gif': { extension: 'gif', matches: (buffer) => buffer.subarray(0, 6).toString('ascii') === 'GIF87a' || buffer.subarray(0, 6).toString('ascii') === 'GIF89a' },
    'image/webp': { extension: 'webp', matches: (buffer) => buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP' },
});

const invalidAvatarError = () => {
    const error = new Error('Uploaded avatar content is not a supported image');
    error.code = 'INVALID_AVATAR_FILE';
    error.statusCode = 400;
    return error;
};

const storeAvatar = async (file) => {
    const imageType = IMAGE_TYPES[file?.mimetype];
    if (!imageType || !Buffer.isBuffer(file.buffer) || !imageType.matches(file.buffer)) {
        throw invalidAvatarError();
    }

    await fs.mkdir(avatarDirectory, { recursive: true });

    const filename = `avatar-${crypto.randomUUID()}.${imageType.extension}`;
    const filePath = path.join(avatarDirectory, filename);
    await fs.writeFile(filePath, file.buffer, { flag: 'wx' });

    return {
        url: `${avatarUrlPrefix}${filename}`,
        filePath,
    };
};

const removeStoredAvatar = async (avatarUrl) => {
    if (typeof avatarUrl !== 'string' || !avatarUrl.startsWith(avatarUrlPrefix)) return;

    const filename = path.basename(avatarUrl);
    if (!/^avatar-[0-9a-f-]+\.(?:jpg|png|gif|webp)$/i.test(filename)) return;

    const filePath = path.join(avatarDirectory, filename);
    await fs.rm(filePath, { force: true });
};

module.exports = {
    removeStoredAvatar,
    storeAvatar,
};

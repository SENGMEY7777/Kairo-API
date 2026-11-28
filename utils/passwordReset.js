'use strict';

const crypto = require('node:crypto');

const RESET_TOKEN_BYTES = 32;
const RESET_TOKEN_TTL_MINUTES = 15;

const generateResetToken = () => crypto.randomBytes(RESET_TOKEN_BYTES).toString('base64url');

const hashResetToken = (token) => crypto
    .createHash('sha256')
    .update(String(token), 'utf8')
    .digest('hex');

const getResetTokenExpiry = (now = Date.now(), ttlMinutes = RESET_TOKEN_TTL_MINUTES) => (
    new Date(now + (Number(ttlMinutes) * 60 * 1000))
);

module.exports = {
    RESET_TOKEN_BYTES,
    RESET_TOKEN_TTL_MINUTES,
    generateResetToken,
    hashResetToken,
    getResetTokenExpiry,
};

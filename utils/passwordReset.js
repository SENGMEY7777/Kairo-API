'use strict';

const crypto = require('node:crypto');

const RESET_TOKEN_BYTES = 32;
const RESET_TOKEN_TTL_MINUTES = 15;
const RESET_OTP_TTL_MINUTES = 10;
const RESET_OTP_MAX_ATTEMPTS = 5;
const RESET_OTP_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';

const generateResetToken = () => crypto.randomBytes(RESET_TOKEN_BYTES).toString('base64url');

const hashResetToken = (token) => crypto
    .createHash('sha256')
    .update(String(token), 'utf8')
    .digest('hex');

const generateResetOtp = () => Array.from({ length: 6 }, () => (
    RESET_OTP_ALPHABET[crypto.randomInt(0, RESET_OTP_ALPHABET.length)]
)).join('');

const getResetTokenExpiry = (now = Date.now(), ttlMinutes = RESET_TOKEN_TTL_MINUTES) => (
    new Date(now + (Number(ttlMinutes) * 60 * 1000))
);

module.exports = {
    RESET_TOKEN_BYTES,
    RESET_TOKEN_TTL_MINUTES,
    RESET_OTP_TTL_MINUTES,
    RESET_OTP_MAX_ATTEMPTS,
    RESET_OTP_ALPHABET,
    generateResetToken,
    generateResetOtp,
    hashResetToken,
    getResetTokenExpiry,
};

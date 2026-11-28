const test = require('node:test');
const assert = require('node:assert/strict');

const {
    RESET_TOKEN_BYTES,
    RESET_OTP_MAX_ATTEMPTS,
    RESET_OTP_TTL_MINUTES,
    RESET_TOKEN_TTL_MINUTES,
    generateResetOtp,
    generateResetToken,
    getResetTokenExpiry,
    hashResetToken,
} = require('../utils/passwordReset');

test('generates high-entropy URL-safe reset tokens and stores only a fixed hash', () => {
    const first = generateResetToken();
    const second = generateResetToken();

    assert.equal(RESET_TOKEN_BYTES, 32);
    assert.equal(first.length, 43);
    assert.match(first, /^[A-Za-z0-9_-]+$/);
    assert.notEqual(first, second);
    assert.equal(hashResetToken(first).length, 64);
    assert.equal(hashResetToken(first), hashResetToken(first));
    assert.notEqual(hashResetToken(first), first);
});

test('creates a 15-minute reset-token expiry by default', () => {
    const now = Date.UTC(2026, 10, 28, 12, 0, 0);
    const expiry = getResetTokenExpiry(now);

    assert.equal(RESET_TOKEN_TTL_MINUTES, 15);
    assert.equal(expiry.getTime(), now + (15 * 60 * 1000));
});

test('generates a six-character alphanumeric OTP with secure defaults', () => {
    const otp = generateResetOtp();

    assert.match(otp, /^[A-Za-z0-9]{6}$/);
    assert.equal(RESET_OTP_TTL_MINUTES, 5);
    assert.equal(RESET_OTP_MAX_ATTEMPTS, 5);
});

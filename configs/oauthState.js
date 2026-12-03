'use strict';

const crypto = require('node:crypto');

const STATE_TTL_SECONDS = 10 * 60;

const getStateSecret = () => {
    const secret = String(process.env.JWT_SECRET || '').trim();
    if (!secret) {
        const error = new Error('JWT_SECRET is required for OAuth state validation');
        error.code = 'OAUTH_STATE_NOT_CONFIGURED';
        error.statusCode = 503;
        throw error;
    }
    return secret;
};

const signState = (value) => crypto
    .createHmac('sha256', getStateSecret())
    .update(value)
    .digest('base64url');

const createOAuthState = () => {
    const payload = `${Date.now()}.${crypto.randomBytes(24).toString('base64url')}`;
    return `${payload}.${signState(payload)}`;
};

const safeEqual = (left, right) => {
    const leftBuffer = Buffer.from(String(left || ''));
    const rightBuffer = Buffer.from(String(right || ''));
    return leftBuffer.length === rightBuffer.length
        && crypto.timingSafeEqual(leftBuffer, rightBuffer);
};

const verifyOAuthState = (state, cookieState) => {
    if (!state || !cookieState || !safeEqual(state, cookieState)) return false;

    const parts = String(state).split('.');
    if (parts.length !== 3) return false;

    const [timestamp, nonce, signature] = parts;
    if (!timestamp || !nonce || !signature || !safeEqual(signature, signState(`${timestamp}.${nonce}`))) {
        return false;
    }

    const age = Date.now() - Number(timestamp);
    return Number.isFinite(age) && age >= 0 && age <= STATE_TTL_SECONDS * 1000;
};

const parseCookies = (header = '') => String(header)
    .split(';')
    .map((part) => part.trim().split('='))
    .filter(([name, value]) => name && value)
    .reduce((cookies, [name, ...valueParts]) => {
        cookies[name] = decodeURIComponent(valueParts.join('='));
        return cookies;
    }, {});

const serializeStateCookie = (cookieName, value, maxAge = STATE_TTL_SECONDS) => {
    const attributes = [
        `${cookieName}=${encodeURIComponent(value || '')}`,
        'HttpOnly',
        'SameSite=Lax',
        'Path=/api/v1',
        `Max-Age=${maxAge}`,
    ];
    if (process.env.NODE_ENV === 'production') attributes.push('Secure');
    return attributes.join('; ');
};

const getStateCookie = (req, cookieName) => parseCookies(req.headers.cookie || '')[cookieName] || '';

module.exports = {
    STATE_TTL_SECONDS,
    createOAuthState,
    verifyOAuthState,
    serializeStateCookie,
    getStateCookie,
};

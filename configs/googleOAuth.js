'use strict';

const crypto = require('node:crypto');

const STATE_COOKIE_NAME = 'kairo_google_oauth_state';
const STATE_TTL_SECONDS = 10 * 60;

const getFrontendUrl = () => {
    const configuredUrl = process.env.FRONTEND_URL || process.env.WEB_APP_URL;
    if (configuredUrl) return String(configuredUrl).replace(/\/+$/, '');
    if (process.env.NODE_ENV === 'production') {
        return String(process.env.APP_URL || 'https://kairo-sengmey-dev.duckdns.org').replace(/\/+$/, '');
    }
    return 'http://localhost:5173';
};

const getGoogleOAuthConfig = () => {
    const clientId = String(process.env.GOOGLE_CLIENT_ID || '').trim();
    const clientSecret = String(process.env.GOOGLE_CLIENT_SECRET || '').trim();
    const redirectUri = String(
        process.env.GOOGLE_REDIRECT_URI
        || `http://localhost:${process.env.PORT || 8080}/api/v1/auth/google/callback`,
    ).trim();

    if (!clientId || !clientSecret || !redirectUri) {
        const error = new Error('Google OAuth credentials are not configured');
        error.code = 'GOOGLE_OAUTH_NOT_CONFIGURED';
        error.statusCode = 503;
        throw error;
    }

    return {
        clientId,
        clientSecret,
        redirectUri,
        frontendCallbackUrl: `${getFrontendUrl()}/oauth/google/callback`,
    };
};

const getStateSecret = () => {
    const secret = String(process.env.JWT_SECRET || '').trim();
    if (!secret) {
        const error = new Error('JWT_SECRET is required for Google OAuth state validation');
        error.code = 'GOOGLE_OAUTH_NOT_CONFIGURED';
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

const serializeStateCookie = (value, maxAge = STATE_TTL_SECONDS) => {
    const attributes = [
        `${STATE_COOKIE_NAME}=${encodeURIComponent(value || '')}`,
        'HttpOnly',
        'SameSite=Lax',
        // Support both /api/v1/auth and the existing /api/v1/developer/auth
        // aliases used by the configured Google callback.
        'Path=/api/v1',
        `Max-Age=${maxAge}`,
    ];
    if (process.env.NODE_ENV === 'production') attributes.push('Secure');
    return attributes.join('; ');
};

const getStateCookie = (req) => parseCookies(req.headers.cookie || '')[STATE_COOKIE_NAME] || '';

module.exports = {
    STATE_COOKIE_NAME,
    STATE_TTL_SECONDS,
    getGoogleOAuthConfig,
    createOAuthState,
    verifyOAuthState,
    serializeStateCookie,
    getStateCookie,
};

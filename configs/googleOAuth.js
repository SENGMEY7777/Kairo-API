'use strict';

const oauthState = require('./oauthState');

const STATE_COOKIE_NAME = 'kairo_google_oauth_state';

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

const serializeStateCookie = (value, maxAge) => (
    oauthState.serializeStateCookie(STATE_COOKIE_NAME, value, maxAge)
);

const getStateCookie = (req) => oauthState.getStateCookie(req, STATE_COOKIE_NAME);

module.exports = {
    STATE_COOKIE_NAME,
    STATE_TTL_SECONDS: oauthState.STATE_TTL_SECONDS,
    getGoogleOAuthConfig,
    createOAuthState: oauthState.createOAuthState,
    verifyOAuthState: oauthState.verifyOAuthState,
    serializeStateCookie,
    getStateCookie,
};

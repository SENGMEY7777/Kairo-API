'use strict';

const sendResponse = require('../../utils/responseHelper');
const googleOAuthService = require('../../services/auth/googleOAuthService');
const {
    getGoogleOAuthConfig,
    createOAuthState,
    verifyOAuthState,
    serializeStateCookie,
    getStateCookie,
} = require('../../configs/googleOAuth');

const redirectWithError = (res, frontendCallbackUrl, message) => {
    const url = new URL(frontendCallbackUrl);
    url.searchParams.set('error', message);
    return res.redirect(url.toString());
};

const start = (req, res, next) => {
    try {
        const { clientId, redirectUri } = getGoogleOAuthConfig();
        const state = createOAuthState();
        const authorizationUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
        authorizationUrl.searchParams.set('client_id', clientId);
        authorizationUrl.searchParams.set('redirect_uri', redirectUri);
        authorizationUrl.searchParams.set('response_type', 'code');
        authorizationUrl.searchParams.set('scope', 'openid email profile');
        authorizationUrl.searchParams.set('state', state);
        authorizationUrl.searchParams.set('prompt', 'select_account');

        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('Set-Cookie', serializeStateCookie(state));
        return res.redirect(authorizationUrl.toString());
    } catch (error) {
        return next(error);
    }
};

const callback = async (req, res, next) => {
    let config;
    try {
        config = getGoogleOAuthConfig();
    } catch (error) {
        return next(error);
    }

    const clearStateCookie = serializeStateCookie('', 0);
    res.setHeader('Set-Cookie', clearStateCookie);

    if (req.query.error) {
        return redirectWithError(res, config.frontendCallbackUrl, 'Google sign-in was cancelled.');
    }

    if (!verifyOAuthState(req.query.state, getStateCookie(req))) {
        return redirectWithError(res, config.frontendCallbackUrl, 'Google sign-in could not be verified. Please try again.');
    }

    try {
        const session = await googleOAuthService.signInWithGoogleCode(req.query.code, {
            ipAddress: req.ip,
            userAgent: req.get('user-agent'),
        });
        const exchangeCode = googleOAuthService.createExchangeCode(session);
        const callbackUrl = new URL(config.frontendCallbackUrl);
        callbackUrl.searchParams.set('code', exchangeCode);
        return res.redirect(callbackUrl.toString());
    } catch (error) {
        const message = error.code === 'OAUTH_ACCOUNT_TYPE_NOT_SUPPORTED'
            ? error.message
            : 'Google sign-in failed. Please try again.';
        return redirectWithError(res, config.frontendCallbackUrl, message);
    }
};

const exchange = (req, res, next) => {
    try {
        const code = String(req.body?.code || '').trim();
        if (!code) {
            const error = new Error('Google exchange code is required');
            error.code = 'VALIDATION_ERROR';
            throw error;
        }
        const session = googleOAuthService.consumeExchangeCode(code);
        return sendResponse(res, 200, true, 'Google login successful', session);
    } catch (error) {
        return next(error);
    }
};

module.exports = {start, callback, exchange};

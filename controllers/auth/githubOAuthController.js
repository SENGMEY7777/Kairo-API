'use strict';

const sendResponse = require('../../utils/responseHelper');
const githubOAuthService = require('../../services/auth/githubOAuthService');
const {
    getGithubOAuthConfig,
    createOAuthState,
    verifyOAuthState,
    serializeStateCookie,
    getStateCookie,
} = require('../../configs/githubOAuth');

const redirectWithError = (res, frontendCallbackUrl, message) => {
    const url = new URL(frontendCallbackUrl);
    url.searchParams.set('error', message);
    return res.redirect(url.toString());
};

const start = (req, res, next) => {
    try {
        const { clientId, redirectUri } = getGithubOAuthConfig();
        const state = createOAuthState();
        const authorizationUrl = new URL('https://github.com/login/oauth/authorize');
        authorizationUrl.searchParams.set('client_id', clientId);
        authorizationUrl.searchParams.set('redirect_uri', redirectUri);
        authorizationUrl.searchParams.set('scope', 'read:user user:email');
        authorizationUrl.searchParams.set('state', state);
        authorizationUrl.searchParams.set('allow_signup', 'true');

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
        config = getGithubOAuthConfig();
    } catch (error) {
        return next(error);
    }

    res.setHeader('Set-Cookie', serializeStateCookie('', 0));

    if (req.query.error) {
        return redirectWithError(res, config.frontendCallbackUrl, 'GitHub sign-in was cancelled.');
    }

    if (!verifyOAuthState(req.query.state, getStateCookie(req))) {
        return redirectWithError(res, config.frontendCallbackUrl, 'GitHub sign-in could not be verified. Please try again.');
    }

    try {
        const session = await githubOAuthService.signInWithGithubCode(req.query.code, {
            ipAddress: req.ip,
            userAgent: req.get('user-agent'),
        });
        const exchangeCode = githubOAuthService.createExchangeCode(session);
        const callbackUrl = new URL(config.frontendCallbackUrl);
        callbackUrl.searchParams.set('code', exchangeCode);
        return res.redirect(callbackUrl.toString());
    } catch (error) {
        const message = error.code === 'OAUTH_ACCOUNT_TYPE_NOT_SUPPORTED'
            || error.code === 'GITHUB_EMAIL_NOT_VERIFIED'
            ? error.message
            : 'GitHub sign-in failed. Please try again.';
        return redirectWithError(res, config.frontendCallbackUrl, message);
    }
};

const exchange = (req, res, next) => {
    try {
        const code = String(req.body?.code || '').trim();
        if (!code) {
            const error = new Error('GitHub exchange code is required');
            error.code = 'VALIDATION_ERROR';
            throw error;
        }
        const session = githubOAuthService.consumeExchangeCode(code);
        return sendResponse(res, 200, true, 'GitHub login successful', session);
    } catch (error) {
        return next(error);
    }
};

module.exports = {start, callback, exchange};

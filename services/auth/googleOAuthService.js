'use strict';

const crypto = require('node:crypto');
const jwt = require('jsonwebtoken');
const developerModel = require('../../models/developers/developerModel');
const { recordLoginEvent } = require('../../models/auth/loginActivityModel');
const { hashPassword } = require('../../utils/password');
const { getJwtConfig } = require('../../configs/jwt');
const { getGoogleOAuthConfig } = require('../../configs/googleOAuth');

const exchangeCodes = new Map();
const EXCHANGE_CODE_TTL_MS = 60 * 1000;

const createOAuthError = (message, code, statusCode = 400) => {
    const error = new Error(message);
    error.code = code;
    error.statusCode = statusCode;
    return error;
};

const requestGoogleToken = async (code) => {
    const { clientId, clientSecret, redirectUri } = getGoogleOAuthConfig();
    const body = new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
    });

    let response;
    try {
        response = await fetch('https://oauth2.googleapis.com/token', {
            method: 'POST',
            headers: {'Content-Type': 'application/x-www-form-urlencoded'},
            body,
        });
    } catch {
        throw createOAuthError('Google sign-in is temporarily unavailable', 'GOOGLE_OAUTH_UNAVAILABLE', 502);
    }

    const payload = await response.json().catch(() => null);
    if (!response.ok || !payload?.access_token) {
        throw createOAuthError('Google sign-in could not be completed', 'GOOGLE_TOKEN_EXCHANGE_FAILED', 502);
    }

    return payload.access_token;
};

const requestGoogleProfile = async (accessToken) => {
    let response;
    try {
        response = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
            headers: {Authorization: `Bearer ${accessToken}`},
        });
    } catch {
        throw createOAuthError('Google sign-in is temporarily unavailable', 'GOOGLE_OAUTH_UNAVAILABLE', 502);
    }

    const profile = await response.json().catch(() => null);
    if (!response.ok || !profile?.sub || !profile?.email || profile.email_verified !== true) {
        throw createOAuthError('Google did not return a verified email address', 'GOOGLE_PROFILE_INVALID', 401);
    }

    return profile;
};

const publicUser = (user) => ({
    id: user.id,
    email: user.email,
    full_name: user.full_name,
    phone_number: user.phone_number,
    gender: user.gender,
    avatar_url: user.avatar_url,
    role: user.role,
    is_verified: user.is_verified,
    created_at: user.created_at,
    updated_at: user.updated_at,
});

const createSession = (user) => {
    const { secret, algorithm, issuer, audience, expiresIn } = getJwtConfig();
    const token = jwt.sign(
        {
            sub: String(user.id),
            role: user.role,
            token_version: Number(user.token_version),
        },
        secret,
        {algorithm, expiresIn, issuer, audience},
    );

    return {token, user: publicUser(user)};
};

const findOrCreateDeveloper = async (profile) => {
    const email = String(profile.email).trim().toLowerCase();
    let user = await developerModel.findUserByEmail(email);

    if (user) {
        if (user.role !== 'DEVELOPER') {
            throw createOAuthError(
                'Google sign-in is available for developer accounts only',
                'OAUTH_ACCOUNT_TYPE_NOT_SUPPORTED',
                403,
            );
        }
        if (Number(user.is_active) !== 1) {
            throw createOAuthError('Your account is inactive', 'ACCOUNT_INACTIVE', 403);
        }
        await developerModel.markGoogleVerified(user.id);
        await developerModel.updateOAuthAvatar(user.id, profile.picture || null);
        user = await developerModel.findUserByEmail(email);
        return user;
    }

    const secureUserId = crypto.randomUUID();
    const unusablePassword = `${crypto.randomBytes(48).toString('base64url')}!aA1`;
    const passwordHash = await hashPassword(unusablePassword);

    try {
        await developerModel.createOAuthUser({
            id: secureUserId,
            email,
            passwordHash,
            fullName: String(profile.name || email.split('@')[0]).slice(0, 100),
            avatarUrl: profile.picture || null,
            googleSubject: String(profile.sub),
        });
    } catch (error) {
        if (error.code !== 'ER_DUP_ENTRY') throw error;
    }

    user = await developerModel.findUserByEmail(email);
    if (!user) {
        throw createOAuthError('Google account could not be created', 'GOOGLE_ACCOUNT_CREATE_FAILED', 500);
    }
    return user;
};

const signInWithGoogleCode = async (code, requestMeta = {}) => {
    if (!code) throw createOAuthError('Google authorization code is required', 'GOOGLE_CODE_REQUIRED');
    const accessToken = await requestGoogleToken(code);
    const profile = await requestGoogleProfile(accessToken);
    const user = await findOrCreateDeveloper(profile);
    await recordLoginEvent({
        userId: user.id,
        email: user.email,
        authMethod: 'GOOGLE',
        status: 'SUCCESS',
        ipAddress: requestMeta.ipAddress,
        userAgent: requestMeta.userAgent,
    });
    return createSession(user);
};

const createExchangeCode = (session) => {
    const code = crypto.randomBytes(32).toString('base64url');
    exchangeCodes.set(code, {
        session,
        expiresAt: Date.now() + EXCHANGE_CODE_TTL_MS,
    });
    const timer = setTimeout(() => exchangeCodes.delete(code), EXCHANGE_CODE_TTL_MS);
    timer.unref?.();
    return code;
};

const consumeExchangeCode = (code) => {
    const record = exchangeCodes.get(String(code || ''));
    exchangeCodes.delete(String(code || ''));
    if (!record || record.expiresAt <= Date.now()) {
        throw createOAuthError('The Google sign-in session expired. Please try again.', 'OAUTH_EXCHANGE_CODE_INVALID', 400);
    }
    return record.session;
};

module.exports = {
    signInWithGoogleCode,
    createExchangeCode,
    consumeExchangeCode,
};

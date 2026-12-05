'use strict';

const crypto = require('node:crypto');
const jwt = require('jsonwebtoken');
const developerModel = require('../../models/developers/developerModel');
const { recordLoginEvent } = require('../../models/auth/loginActivityModel');
const { hashPassword } = require('../../utils/password');
const { getJwtConfig } = require('../../configs/jwt');
const { getGithubOAuthConfig } = require('../../configs/githubOAuth');

const exchangeCodes = new Map();
const EXCHANGE_CODE_TTL_MS = 60 * 1000;

const createOAuthError = (message, code, statusCode = 400) => {
    const error = new Error(message);
    error.code = code;
    error.statusCode = statusCode;
    return error;
};

const githubRequest = async (url, options = {}) => {
    try {
        return await fetch(url, {
            ...options,
            headers: {
                Accept: 'application/vnd.github+json',
                'X-GitHub-Api-Version': '2022-11-28',
                ...(options.headers || {}),
            },
        });
    } catch {
        throw createOAuthError('GitHub sign-in is temporarily unavailable', 'GITHUB_OAUTH_UNAVAILABLE', 502);
    }
};

const requestGithubToken = async (code) => {
    const { clientId, clientSecret, redirectUri } = getGithubOAuthConfig();
    const body = new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        code,
        redirect_uri: redirectUri,
    });
    const response = await githubRequest('https://github.com/login/oauth/access_token', {
        method: 'POST',
        headers: {
            Accept: 'application/json',
            'Content-Type': 'application/x-www-form-urlencoded',
        },
        body,
    });
    const payload = await response.json().catch(() => null);

    if (!response.ok || !payload?.access_token) {
        throw createOAuthError('GitHub sign-in could not be completed', 'GITHUB_TOKEN_EXCHANGE_FAILED', 502);
    }

    return payload.access_token;
};

const requestGithubProfile = async (accessToken) => {
    const profileResponse = await githubRequest('https://api.github.com/user', {
        headers: {Authorization: `Bearer ${accessToken}`},
    });
    const profile = await profileResponse.json().catch(() => null);

    if (!profileResponse.ok || !profile?.id || !profile?.login) {
        throw createOAuthError('GitHub profile could not be loaded', 'GITHUB_PROFILE_INVALID', 401);
    }

    const emailsResponse = await githubRequest('https://api.github.com/user/emails', {
        headers: {Authorization: `Bearer ${accessToken}`},
    });
    const emails = await emailsResponse.json().catch(() => []);
    const verifiedEmail = Array.isArray(emails)
        ? emails.find((item) => item?.primary && item?.verified)?.email
            || emails.find((item) => item?.verified)?.email
        : null;
    const email = String(verifiedEmail || profile.email || '').trim().toLowerCase();

    if (!emailsResponse.ok || !email) {
        throw createOAuthError(
            'GitHub did not return a verified email address. Please make your email public or verified in GitHub.',
            'GITHUB_EMAIL_NOT_VERIFIED',
            401,
        );
    }

    return {
        email,
        subject: String(profile.id),
        fullName: String(profile.name || profile.login).slice(0, 100),
        avatarUrl: profile.avatar_url || null,
    };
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
    let user = await developerModel.findUserByEmail(profile.email);

    if (user) {
        if (user.role !== 'DEVELOPER') {
            throw createOAuthError(
                'GitHub sign-in is available for developer accounts only',
                'OAUTH_ACCOUNT_TYPE_NOT_SUPPORTED',
                403,
            );
        }
        if (Number(user.is_active) !== 1) {
            throw createOAuthError('Your account is inactive', 'ACCOUNT_INACTIVE', 403);
        }
        await developerModel.markOAuthVerified(user.id);
        await developerModel.updateOAuthAvatar(user.id, profile.avatarUrl || null);
        user = await developerModel.findUserByEmail(profile.email);
        return user;
    }

    const secureUserId = crypto.randomUUID();
    const unusablePassword = `${crypto.randomBytes(48).toString('base64url')}!aA1`;
    const passwordHash = await hashPassword(unusablePassword);

    try {
        await developerModel.createOAuthUser({
            id: secureUserId,
            email: profile.email,
            passwordHash,
            fullName: profile.fullName,
            avatarUrl: profile.avatarUrl,
        });
    } catch (error) {
        if (error.code !== 'ER_DUP_ENTRY') throw error;
    }

    user = await developerModel.findUserByEmail(profile.email);
    if (!user) {
        throw createOAuthError('GitHub account could not be created', 'GITHUB_ACCOUNT_CREATE_FAILED', 500);
    }
    return user;
};

const signInWithGithubCode = async (code, requestMeta = {}) => {
    if (!code) throw createOAuthError('GitHub authorization code is required', 'GITHUB_CODE_REQUIRED');
    const accessToken = await requestGithubToken(code);
    const profile = await requestGithubProfile(accessToken);
    const user = await findOrCreateDeveloper(profile);
    await recordLoginEvent({
        userId: user.id,
        email: user.email,
        authMethod: 'GITHUB',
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
        throw createOAuthError('The GitHub sign-in session expired. Please try again.', 'OAUTH_EXCHANGE_CODE_INVALID', 400);
    }
    return record.session;
};

module.exports = {
    signInWithGithubCode,
    createExchangeCode,
    consumeExchangeCode,
};

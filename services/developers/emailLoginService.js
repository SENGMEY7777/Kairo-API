'use strict';

const crypto = require('node:crypto');
const emailLoginModel = require('../../models/developers/emailLoginModel');
const { recordLoginEvent } = require('../../models/auth/loginActivityModel');
const developerService = require('./developerService');
const logger = require('../../utils/logger');
const { sendEmailLoginLink } = require('../../utils/mailService');
const {
    RESET_OTP_MAX_ATTEMPTS,
    generateResetOtp,
    generateResetToken,
    hashResetToken,
    getResetTokenExpiry,
} = require('../../utils/passwordReset');

const EMAIL_LOGIN_TTL_MINUTES = 10;
const GENERIC_LOGIN_MESSAGE = 'If an account exists for this email, a sign-in link and OTP code will be sent shortly.';

const requestLoginLink = async ({ email, requestedIp, userAgent }) => {
    const normalizedEmail = String(email || '').trim().toLowerCase();
    const user = await emailLoginModel.findUserByEmail(normalizedEmail);

    // Do not reveal whether an email belongs to a KAIRO account.
    if (
        !user
        || user.role !== 'DEVELOPER'
        || Number(user.is_active) !== 1
        || Number(user.is_verified) !== 1
    ) {
        return { message: GENERIC_LOGIN_MESSAGE };
    }

    const rawToken = generateResetToken();
    const tokenHash = hashResetToken(rawToken);
    const otp = generateResetOtp().toUpperCase();
    const otpHash = hashResetToken(otp);
    const expiresAt = getResetTokenExpiry(Date.now(), EMAIL_LOGIN_TTL_MINUTES);

    try {
        await emailLoginModel.createLoginToken({
            id: crypto.randomUUID(),
            userId: user.id,
            tokenHash,
            expiresAt,
            requestedIp: String(requestedIp || '').slice(0, 45) || null,
            userAgent: String(userAgent || '').slice(0, 512) || null,
        });
        await emailLoginModel.createLoginOtp({
            id: crypto.randomUUID(),
            userId: user.id,
            otpHash,
            expiresAt,
            requestedIp: String(requestedIp || '').slice(0, 45) || null,
            userAgent: String(userAgent || '').slice(0, 512) || null,
        });
    } catch (error) {
        await emailLoginModel.revokeLoginToken(tokenHash).catch(() => {});
        await emailLoginModel.revokeLoginOtp(otpHash).catch(() => {});
        throw error;
    }

    try {
        const result = await sendEmailLoginLink(user.email, rawToken, otp, user.full_name || 'Developer');
        if (result?.error) {
            throw new Error(result.error);
        }
    } catch (error) {
        await emailLoginModel.revokeLoginToken(tokenHash).catch((revokeError) => {
            logger.error('Failed to revoke an undelivered email login token', revokeError);
        });
        await emailLoginModel.revokeLoginOtp(otpHash).catch((revokeError) => {
            logger.error('Failed to revoke an undelivered email login OTP', revokeError);
        });
        logger.error('Email login link delivery failed', error);
    }

    return { message: GENERIC_LOGIN_MESSAGE };
};

const verifyLoginOtp = async ({ email, otp, ipAddress, userAgent }) => {
    const normalizedEmail = String(email || '').trim().toLowerCase();
    const record = await emailLoginModel.consumeLoginOtp({
        email: normalizedEmail,
        otpHash: hashResetToken(String(otp || '').trim().toUpperCase()),
        maxAttempts: RESET_OTP_MAX_ATTEMPTS,
    });

    if (!record) {
        await recordLoginEvent({
            email: normalizedEmail || null,
            authMethod: 'EMAIL_OTP',
            status: 'FAILED',
            ipAddress,
            userAgent,
        });
        const error = new Error('This OTP code is invalid or has expired.');
        error.code = 'INVALID_EMAIL_LOGIN_OTP';
        error.statusCode = 401;
        throw error;
    }

    if (record.role !== 'DEVELOPER' || Number(record.is_active) !== 1 || Number(record.is_verified) !== 1) {
        await recordLoginEvent({
            userId: record.id,
            email: record.email,
            authMethod: 'EMAIL_OTP',
            status: 'FAILED',
            ipAddress,
            userAgent,
        });
        const error = new Error('This account cannot use email sign-in.');
        error.code = 'EMAIL_LOGIN_NOT_ALLOWED';
        error.statusCode = 403;
        throw error;
    }

    await recordLoginEvent({
        userId: record.id,
        email: record.email,
        authMethod: 'EMAIL_OTP',
        status: 'SUCCESS',
        ipAddress,
        userAgent,
    });

    return developerService.createSession(record);
};

const exchangeLoginToken = async (token, requestMeta = {}) => {
    const normalizedToken = String(token || '').trim();
    const record = await emailLoginModel.consumeLoginToken(hashResetToken(normalizedToken));

    if (!record) {
        await recordLoginEvent({
            authMethod: 'EMAIL_LINK',
            status: 'FAILED',
            ipAddress: requestMeta.ipAddress,
            userAgent: requestMeta.userAgent,
        });
        const error = new Error('This sign-in link is invalid or has expired.');
        error.code = 'INVALID_EMAIL_LOGIN_TOKEN';
        error.statusCode = 401;
        throw error;
    }

    if (record.role !== 'DEVELOPER' || Number(record.is_active) !== 1 || Number(record.is_verified) !== 1) {
        await recordLoginEvent({
            userId: record.id,
            email: record.email,
            authMethod: 'EMAIL_LINK',
            status: 'FAILED',
            ipAddress: requestMeta.ipAddress,
            userAgent: requestMeta.userAgent,
        });
        const error = new Error('This account cannot use email sign-in.');
        error.code = 'EMAIL_LOGIN_NOT_ALLOWED';
        error.statusCode = 403;
        throw error;
    }

    await recordLoginEvent({
        userId: record.id,
        email: record.email,
        authMethod: 'EMAIL_LINK',
        status: 'SUCCESS',
        ipAddress: requestMeta.ipAddress,
        userAgent: requestMeta.userAgent,
    });

    return developerService.createSession(record);
};

module.exports = {
    EMAIL_LOGIN_TTL_MINUTES,
    GENERIC_LOGIN_MESSAGE,
    requestLoginLink,
    exchangeLoginToken,
    verifyLoginOtp,
};

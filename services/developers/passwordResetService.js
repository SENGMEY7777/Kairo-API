'use strict';

const crypto = require('node:crypto');
const passwordResetModel = require('../../models/developers/passwordResetModel');
const logger = require('../../utils/logger');
const {
    sendPasswordResetSuccessEmail,
    sendOTPEmail,
    sendResetLinkEmail,
} = require('../../utils/mailService');
const { PASSWORD_REGEX } = require('../../validators/commonValidator');
const { hashPassword } = require('../../utils/password');
const {
    RESET_OTP_MAX_ATTEMPTS,
    RESET_OTP_TTL_MINUTES,
    RESET_TOKEN_TTL_MINUTES,
    generateResetToken,
    generateResetOtp,
    getResetTokenExpiry,
    hashResetToken,
} = require('../../utils/passwordReset');

const GENERIC_RESET_MESSAGE = 'If an account exists for this email, password reset instructions will be sent shortly.';

const invalidResetTokenError = () => {
    const error = new Error('This password reset link is invalid or has expired.');
    error.code = 'INVALID_PASSWORD_RESET_TOKEN';
    return error;
};

const invalidResetOtpError = () => {
    const error = new Error('This OTP is invalid, expired, or has reached the maximum number of attempts.');
    error.code = 'INVALID_PASSWORD_RESET_OTP';
    return error;
};

const requestPasswordReset = async ({ email, requestedIp, userAgent }) => {
    const normalizedEmail = String(email || '').trim().toLowerCase();
    const user = await passwordResetModel.findUserByEmail(normalizedEmail);

    // Always return the same response for known and unknown email addresses.
    if (!user || Number(user.is_active) !== 1) {
        return { message: GENERIC_RESET_MESSAGE };
    }

    const rawToken = generateResetToken();
    const tokenHash = hashResetToken(rawToken);
    const expiresAt = getResetTokenExpiry();

    await passwordResetModel.createPasswordResetToken({
        id: crypto.randomUUID(),
        userId: user.id,
        tokenHash,
        expiresAt,
        requestedIp: String(requestedIp || '').slice(0, 45) || null,
        userAgent: String(userAgent || '').slice(0, 512) || null,
    });

    try {
        const result = await sendResetLinkEmail(user.email, rawToken, user.full_name || 'Developer');
        if (result?.error) {
            throw new Error(result.error);
        }
    } catch (error) {
        // Never expose mail configuration or account existence through this endpoint.
        await passwordResetModel.revokePasswordResetToken(tokenHash).catch((revokeError) => {
            logger.error('Failed to revoke an undelivered password reset token', revokeError);
        });
        logger.error('Password reset email delivery failed', error);
    }

    return { message: GENERIC_RESET_MESSAGE };
};

const requestPasswordResetOtp = async ({ email, requestedIp, userAgent }) => {
    const normalizedEmail = String(email || '').trim().toLowerCase();
    const user = await passwordResetModel.findUserByEmail(normalizedEmail);

    // Always return the same response for known and unknown email addresses.
    if (!user || Number(user.is_active) !== 1) {
        return { message: GENERIC_RESET_MESSAGE };
    }

    const otp = generateResetOtp();
    const otpHash = hashResetToken(otp);

    await passwordResetModel.createPasswordResetOtp({
        id: crypto.randomUUID(),
        userId: user.id,
        otpHash,
        expiresAt: getResetTokenExpiry(Date.now(), RESET_OTP_TTL_MINUTES),
        requestedIp: String(requestedIp || '').slice(0, 45) || null,
        userAgent: String(userAgent || '').slice(0, 512) || null,
    });

    try {
        const result = await sendOTPEmail(
            user.email,
            otp,
            user.full_name || 'Developer',
        );
        if (result?.error) {
            throw new Error(result.error);
        }
    } catch (error) {
        await passwordResetModel.revokePasswordResetOtp(otpHash).catch((revokeError) => {
            logger.error('Failed to revoke an undelivered password reset OTP', revokeError);
        });
        logger.error('Password reset OTP delivery failed', error);
    }

    return { message: GENERIC_RESET_MESSAGE };
};

const verifyPasswordResetOtp = async ({ email, otp, requestedIp, userAgent }) => {
    const resetToken = generateResetToken();
    const resetTokenHash = hashResetToken(resetToken);
    const verifiedUser = await passwordResetModel.verifyPasswordResetOtp({
        email: String(email || '').trim().toLowerCase(),
        otpHash: hashResetToken(otp),
        grantId: crypto.randomUUID(),
        grantHash: resetTokenHash,
        grantExpiresAt: getResetTokenExpiry(),
        requestedIp: String(requestedIp || '').slice(0, 45) || null,
        userAgent: String(userAgent || '').slice(0, 512) || null,
        maxAttempts: RESET_OTP_MAX_ATTEMPTS,
    });

    if (!verifiedUser) {
        throw invalidResetOtpError();
    }

    return {
        message: 'OTP verified successfully. Use the reset token to choose a new password.',
        resetToken,
        expiresInMinutes: RESET_TOKEN_TTL_MINUTES,
    };
};

const resetPassword = async ({
    token,
    reset_token: providedResetToken,
    email,
    otp,
    password,
    password_hash: passwordHashAlias,
}) => {
    const newPassword = password || passwordHashAlias;

    if (email && otp) {
        return resetPasswordWithOtp({
            email,
            otp,
            password: newPassword,
        });
    }

    if (!PASSWORD_REGEX.test(newPassword)) {
        const error = new Error(
            'Password must be 8-128 characters and contain uppercase, lowercase, number, and one of @$!%*?&',
        );
        error.code = 'VALIDATION_ERROR';
        throw error;
    }

    const passwordHash = await hashPassword(newPassword);
    const resetRecord = await passwordResetModel.consumePasswordResetToken({
        tokenHash: hashResetToken(providedResetToken || token),
        passwordHash,
    });

    if (!resetRecord) {
        throw invalidResetTokenError();
    }

    try {
        const result = await sendPasswordResetSuccessEmail(
            resetRecord.email,
            resetRecord.full_name || 'Developer',
        );
        if (result?.error) {
            logger.warn('Password reset confirmation email was not delivered', { code: result.code });
        }
    } catch (error) {
        // The password has already been changed; email delivery must not undo it.
        logger.error('Password reset confirmation email failed', error);
    }

    return {
        message: 'Password reset successful. Please sign in with your new password.',
    };
};

const resetPasswordWithOtp = async ({ email, otp, password }) => {
    if (!PASSWORD_REGEX.test(password)) {
        const error = new Error(
            'Password must be 8-128 characters and contain uppercase, lowercase, number, and one of @$!%*?&',
        );
        error.code = 'VALIDATION_ERROR';
        throw error;
    }

    const passwordHash = await hashPassword(password);
    const resetOtp = await passwordResetModel.consumePasswordResetOtp({
        email: String(email || '').trim().toLowerCase(),
        otpHash: hashResetToken(otp),
        passwordHash,
        maxAttempts: RESET_OTP_MAX_ATTEMPTS,
    });

    if (!resetOtp) {
        throw invalidResetOtpError();
    }

    try {
        const result = await sendPasswordResetSuccessEmail(
            resetOtp.email,
            resetOtp.full_name || 'Developer',
        );
        if (result?.error) {
            logger.warn('Password reset confirmation email was not delivered', { code: result.code });
        }
    } catch (error) {
        logger.error('Password reset confirmation email failed', error);
    }

    return {
        message: 'Password reset successful. Please sign in with your new password.',
    };
};

module.exports = {
    GENERIC_RESET_MESSAGE,
    requestPasswordReset,
    requestPasswordResetOtp,
    verifyPasswordResetOtp,
    resetPassword,
    resetPasswordWithOtp,
};

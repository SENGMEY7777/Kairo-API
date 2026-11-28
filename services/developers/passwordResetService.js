'use strict';

const crypto = require('node:crypto');
const passwordResetModel = require('../../models/developers/passwordResetModel');
const logger = require('../../utils/logger');
const {
    sendPasswordResetSuccessEmail,
    sendResetLinkEmail,
} = require('../../utils/mailService');
const { PASSWORD_REGEX } = require('../../validators/commonValidator');
const { hashPassword } = require('../../utils/password');
const {
    generateResetToken,
    getResetTokenExpiry,
    hashResetToken,
} = require('../../utils/passwordReset');

const GENERIC_RESET_MESSAGE = 'If an account exists for this email, password reset instructions will be sent shortly.';

const invalidResetTokenError = () => {
    const error = new Error('This password reset link is invalid or has expired.');
    error.code = 'INVALID_PASSWORD_RESET_TOKEN';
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

const resetPassword = async ({ token, password }) => {
    if (!PASSWORD_REGEX.test(password)) {
        const error = new Error(
            'Password must be 8-128 characters and contain uppercase, lowercase, number, and one of @$!%*?&',
        );
        error.code = 'VALIDATION_ERROR';
        throw error;
    }

    const passwordHash = await hashPassword(password);
    const resetToken = await passwordResetModel.consumePasswordResetToken({
        tokenHash: hashResetToken(token),
        passwordHash,
    });

    if (!resetToken) {
        throw invalidResetTokenError();
    }

    try {
        const result = await sendPasswordResetSuccessEmail(
            resetToken.email,
            resetToken.full_name || 'Developer',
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

module.exports = {
    GENERIC_RESET_MESSAGE,
    requestPasswordReset,
    resetPassword,
};

'use strict';

const Joi = require('joi');
const { email, password, verificationToken } = require('../commonValidator');

const forgotPasswordSchema = Joi.object({
    email: email().required().messages({
        'string.empty': 'Email is required',
        'any.required': 'Email is required',
    }),
}).unknown(false);

const resetPasswordSchema = Joi.object({
    token: verificationToken(),
    reset_token: verificationToken(),
    email: email(),
    otp: Joi.string().trim().pattern(/^[A-Za-z0-9]{6}$/),
    password: password(),
    // Compatibility with the request shape used by the existing API client.
    // This is treated as a plain new password and is hashed by the backend;
    // clients must never send a pre-hashed password here.
    password_hash: password(),
    confirm_password: Joi.string().trim().min(8).max(128),
}).unknown(false).custom((value, helpers) => {
    const hasResetToken = Boolean(value.token || value.reset_token);
    const hasOtp = Boolean(value.email && value.otp);
    const newPassword = value.password || value.password_hash;

    if (hasResetToken === hasOtp) {
        return helpers.message({ custom: 'Provide either a reset token or email with OTP' });
    }

    if (!newPassword) {
        return helpers.message({ custom: 'Password is required' });
    }

    if (value.password_hash && value.confirm_password !== value.password_hash) {
        return helpers.message({ custom: 'Password and confirm_password must match' });
    }

    if (value.password && value.confirm_password && value.password !== value.confirm_password) {
        return helpers.message({ custom: 'Password and confirm_password must match' });
    }

    return value;
}).messages({
    'any.custom': '{{#label}} is invalid',
});

const otp = () => Joi.string().trim().pattern(/^[A-Za-z0-9]{6}$/).messages({
    'string.pattern.base': '{{#label}} must be a 6-character code',
});

const forgotPasswordOtpSchema = Joi.object({
    email: email().required().messages({
        'string.empty': 'Email is required',
        'any.required': 'Email is required',
    }),
}).unknown(false);

const resetPasswordOtpSchema = Joi.object({
    email: email().required().messages({
        'string.empty': 'Email is required',
        'any.required': 'Email is required',
    }),
    otp: otp().required().messages({
        'string.empty': 'OTP is required',
        'any.required': 'OTP is required',
    }),
    password: password().required().messages({
        'string.empty': 'Password is required',
        'any.required': 'Password is required',
    }),
}).unknown(false);

const verifyPasswordResetOtpSchema = Joi.object({
    email: email().required().messages({
        'string.empty': 'Email is required',
        'any.required': 'Email is required',
    }),
    otp: otp().required().messages({
        'string.empty': 'OTP is required',
        'any.required': 'OTP is required',
    }),
}).unknown(false);

module.exports = {
    forgotPasswordSchema,
    resetPasswordSchema,
    forgotPasswordOtpSchema,
    resetPasswordOtpSchema,
    verifyPasswordResetOtpSchema,
};

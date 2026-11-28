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
    token: verificationToken().required().messages({
        'string.empty': 'Reset token is required',
        'any.required': 'Reset token is required',
    }),
    password: password().required().messages({
        'string.empty': 'Password is required',
        'any.required': 'Password is required',
    }),
}).unknown(false);

module.exports = {
    forgotPasswordSchema,
    resetPasswordSchema,
};

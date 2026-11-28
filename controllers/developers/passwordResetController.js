'use strict';

const passwordResetService = require('../../services/developers/passwordResetService');
const sendResponse = require('../../utils/responseHelper');

const noStore = (res) => {
    res.set({
        'Cache-Control': 'no-store',
        Pragma: 'no-cache',
    });
};

const sendResetRequestAccepted = (res, message) => {
    noStore(res);
    return sendResponse(res, 202, true, message, {status: 'accepted'});
};

const forgotPassword = async (req, res, next) => {
    try {
        const result = await passwordResetService.requestPasswordReset({
            email: req.body.email,
            requestedIp: req.ip,
            userAgent: req.get('user-agent'),
        });

        return sendResetRequestAccepted(res, result.message);
    } catch (error) {
        return next(error);
    }
};

const forgotPasswordOtp = async (req, res, next) => {
    try {
        const result = await passwordResetService.requestPasswordResetOtp({
            email: req.body.email,
            requestedIp: req.ip,
            userAgent: req.get('user-agent'),
        });

        return sendResetRequestAccepted(res, result.message);
    } catch (error) {
        return next(error);
    }
};

const verifyOtp = async (req, res, next) => {
    try {
        const result = await passwordResetService.verifyPasswordResetOtp({
            email: req.body.email,
            otp: req.body.otp,
            requestedIp: req.ip,
            userAgent: req.get('user-agent'),
        });

        noStore(res);
        return sendResponse(res, 200, true, result.message, {
            reset_token: result.resetToken,
            expires_in_minutes: result.expiresInMinutes,
        });
    } catch (error) {
        return next(error);
    }
};

const resetPassword = async (req, res, next) => {
    try {
        const result = await passwordResetService.resetPassword(req.body);
        noStore(res);
        return sendResponse(res, 200, true, result.message, {status: 'completed'});
    } catch (error) {
        return next(error);
    }
};

const resetPasswordOtp = async (req, res, next) => {
    try {
        const result = await passwordResetService.resetPasswordWithOtp(req.body);
        noStore(res);
        return sendResponse(res, 200, true, result.message, {status: 'completed'});
    } catch (error) {
        return next(error);
    }
};

module.exports = {
    forgotPassword,
    forgotPasswordOtp,
    verifyOtp,
    resetPassword,
    resetPasswordOtp,
};

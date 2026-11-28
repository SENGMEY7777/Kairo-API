'use strict';

const passwordResetService = require('../../services/developers/passwordResetService');
const sendResponse = require('../../utils/responseHelper');

const forgotPassword = async (req, res, next) => {
    try {
        const result = await passwordResetService.requestPasswordReset({
            email: req.body.email,
            requestedIp: req.ip,
            userAgent: req.get('user-agent'),
        });

        return sendResponse(res, 200, true, result.message, null);
    } catch (error) {
        return next(error);
    }
};

const resetPassword = async (req, res, next) => {
    try {
        const result = await passwordResetService.resetPassword(req.body);
        return sendResponse(res, 200, true, result.message, null);
    } catch (error) {
        return next(error);
    }
};

module.exports = {
    forgotPassword,
    resetPassword,
};

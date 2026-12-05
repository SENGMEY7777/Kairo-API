'use strict';

const developerService = require('../../services/developers/developerService');
const emailLoginService = require('../../services/developers/emailLoginService');
const sendResponse = require('../../utils/responseHelper');

const createAccount = async (req, res, next) => {
    try {
        const result = await developerService.createAccount(req.body || {});
        return sendResponse(res, 201, true, 'Developer account created successfully', result);
    } catch (error) {
        return next(error);
    }
};

const listAccounts = async (req, res, next) => {
    try {
        const result = await developerService.listAccounts(req.user);
        return sendResponse(res, 200, true, 'Developer accounts retrieved successfully', result);
    } catch (error) {
        return next(error);
    }
};

const getAccount = async (req, res, next) => {
    try {
        const result = await developerService.getAccount(req.params.id, req.user);
        return sendResponse(res, 200, true, 'Developer account retrieved successfully', result);
    } catch (error) {
        return next(error);
    }
};

const updateAccount = async (req, res, next) => {
    try {
        const result = await developerService.updateAccount(req.params.id, req.user, req.body || {});
        return sendResponse(res, 200, true, 'Developer account updated successfully', result);
    } catch (error) {
        return next(error);
    }
};

const deleteAccount = async (req, res, next) => {
    try {
        const result = await developerService.deleteAccount(
            req.params.id,
            req.user,
            req.body?.currentPassword,
        );
        return sendResponse(res, 200, true, 'Developer account deleted successfully', result);
    } catch (error) {
        return next(error);
    }
};

const getProfile = async (req, res, next) => {
    try {
        const result = await developerService.getAccount(req.user.id, req.user);
        return sendResponse(res, 200, true, 'Developer profile retrieved successfully', result);
    } catch (error) {
        return next(error);
    }
};

const updateProfile = async (req, res, next) => {
    try {
        const result = await developerService.updateAccount(req.user.id, req.user, req.body || {});
        return sendResponse(res, 200, true, 'Developer profile updated successfully', result);
    } catch (error) {
        return next(error);
    }
};

const updateAvatar = async (req, res, next) => {
    try {
        const result = await developerService.updateAvatar(req.user.id, req.user, req.file);
        return sendResponse(res, 200, true, 'Developer avatar updated successfully', result);
    } catch (error) {
        return next(error);
    }
};

const deleteAvatar = async (req, res, next) => {
    try {
        const result = await developerService.deleteAvatar(req.user.id, req.user);
        return sendResponse(res, 200, true, 'Developer avatar deleted successfully', result);
    } catch (error) {
        return next(error);
    }
};

const register = async (req, res, next) => {
    try {
        const result = await developerService.register(req.body);
        return sendResponse(res, 201, true, 'Registration successful', result);
    } catch (error) {
        return next(error);
    }
};

const verifyEmail = async (req, res, next) => {
    try {
        const query = req.validated?.query || req.query || {};
        const token = query.token || (req.body || {}).token;
        const result = await developerService.verifyEmail(token);

        if (req.method === 'GET' && req.headers.accept?.includes('text/html')) {
            return res.status(200).send(`
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Email Verified - KAIRO</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background: #0a0e17; color: #e2e8f0; display: flex; align-items: center; justify-content: center; height: 100vh; margin: 0; }
    .card { background: #131b2e; border: 1px solid rgba(255,255,255,0.08); padding: 40px; border-radius: 16px; text-align: center; max-width: 440px; box-shadow: 0 20px 40px rgba(0,0,0,0.5); }
    .icon { width: 64px; height: 64px; background: rgba(16,185,129,0.15); border-radius: 50%; display: flex; align-items: center; justify-content: center; margin: 0 auto 20px; color: #10b981; font-size: 32px; }
    h1 { font-size: 22px; margin: 0 0 10px; color: #fff; }
    p { color: #94a3b8; font-size: 14px; margin: 0 0 24px; line-height: 1.6; }
    .btn { display: inline-block; background: #2563eb; color: #fff; text-decoration: none; padding: 12px 28px; border-radius: 8px; font-weight: 600; font-size: 14px; transition: background 0.2s; }
    .btn:hover { background: #1d4ed8; }
  </style>
</head>
<body>
  <div class="card">
    <div class="icon">✓</div>
    <h1>Email Verified Successfully</h1>
    <p>Your KAIRO developer account has been confirmed. You can now log in to access the platform.</p>
    <a href="/login" class="btn">Proceed to Login</a>
  </div>
</body>
</html>
            `);
        }

        return sendResponse(res, 200, true, 'Email verified successfully', result);
    } catch (error) {
        if (req.method === 'GET' && req.headers.accept?.includes('text/html')) {
            return res.status(error.statusCode || 400).send(`
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Verification Failed - KAIRO</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background: #0a0e17; color: #e2e8f0; display: flex; align-items: center; justify-content: center; height: 100vh; margin: 0; }
    .card { background: #131b2e; border: 1px solid rgba(255,255,255,0.08); padding: 40px; border-radius: 16px; text-align: center; max-width: 440px; box-shadow: 0 20px 40px rgba(0,0,0,0.5); }
    .icon { width: 64px; height: 64px; background: rgba(239,68,68,0.15); border-radius: 50%; display: flex; align-items: center; justify-content: center; margin: 0 auto 20px; color: #ef4444; font-size: 32px; }
    h1 { font-size: 22px; margin: 0 0 10px; color: #fff; }
    p { color: #94a3b8; font-size: 14px; margin: 0 0 24px; line-height: 1.6; }
    .btn { display: inline-block; background: #334155; color: #fff; text-decoration: none; padding: 12px 28px; border-radius: 8px; font-weight: 600; font-size: 14px; transition: background 0.2s; }
    .btn:hover { background: #475569; }
  </style>
</head>
<body>
  <div class="card">
    <div class="icon">✕</div>
    <h1>Verification Failed</h1>
    <p>${error.message || 'The verification link is invalid or has expired.'}</p>
    <a href="/login" class="btn">Return to Login</a>
  </div>
</body>
</html>
            `);
        }
        return next(error);
    }
};

const resendVerification = async (req, res, next) => {
    try {
        const query = req.validated?.query || req.query || {};
        const email = (req.body || {}).email || query.email;
        await developerService.resendVerificationEmail(email);
        return sendResponse(res, 200, true, 'Verification link resent successfully');
    } catch (error) {
        return next(error);
    }
};

const logout = async (req, res, next) => {
    try {
        await developerService.logout(req.user.sub || req.user.id);
        return sendResponse(res, 200, true, 'Logout successfully!');
    } catch (error) {
        return next(error);
    }
};

const createApiKey = async (req, res, next) => {
    try {
        const result = await developerService.createApiKey(req.user.id);
        return sendResponse(
            res, 201, true,
            'API key created successfully. Store it securely; it will not be shown again.',
            result,
        );
    } catch (error) {
        return next(error);
    }
};

const login = async (req, res, next) => {
    try {
        const { email, password } = req.body || {};

        if (!email || !password) {
            const error = new Error('Email and password are required');
            error.code = 'VALIDATION_ERROR';
            return next(error);
        }

        const result = await developerService.login(email, password, {
            ipAddress: req.ip,
            userAgent: req.get('user-agent'),
        });
        return sendResponse(res, 200, true, 'Login successful', result);
    } catch (error) {
        return next(error);
    }
};

const requestEmailLogin = async (req, res, next) => {
    try {
        const result = await emailLoginService.requestLoginLink({
            email: req.body?.email,
            requestedIp: req.ip,
            userAgent: req.get('user-agent'),
        });

        res.set({
            'Cache-Control': 'no-store',
            Pragma: 'no-cache',
        });
        return sendResponse(res, 202, true, result.message, { status: 'accepted' });
    } catch (error) {
        return next(error);
    }
};

const exchangeEmailLogin = async (req, res, next) => {
    try {
        const result = await emailLoginService.exchangeLoginToken(req.body?.token, {
            ipAddress: req.ip,
            userAgent: req.get('user-agent'),
        });
        res.set({
            'Cache-Control': 'no-store',
            Pragma: 'no-cache',
        });
        return sendResponse(res, 200, true, 'Email sign-in successful', result);
    } catch (error) {
        return next(error);
    }
};

const verifyEmailLoginOtp = async (req, res, next) => {
    try {
        const result = await emailLoginService.verifyLoginOtp({
            email: req.body?.email,
            otp: req.body?.otp,
            ipAddress: req.ip,
            userAgent: req.get('user-agent'),
        });
        res.set({
            'Cache-Control': 'no-store',
            Pragma: 'no-cache',
        });
        return sendResponse(res, 200, true, 'Email OTP sign-in successful', result);
    } catch (error) {
        return next(error);
    }
};

module.exports = {
    createAccount,
    listAccounts,
    getAccount,
    updateAccount,
    deleteAccount,
    getProfile,
    updateProfile,
    updateAvatar,
    deleteAvatar,
    register,
    login,
    requestEmailLogin,
    exchangeEmailLogin,
    verifyEmailLoginOtp,
    verifyEmail,
    resendVerification,
    logout,
    createApiKey,
};

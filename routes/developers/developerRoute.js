const router = require('express').Router();

const isLogin = require('../../middleware/authenticate');
const requireRole = require('../../middleware/authorize');
const { requirePermission } = require('../../middleware/authorize');
const avatarUpload = require('../../middleware/avatarUpload');
const {
    authAttemptLimiter,
    passwordResetRequestLimiter,
    passwordResetCompleteLimiter,
} = require('../../middleware/rateLimiters');
const developerController = require('../../controllers/developers/developerController');
const passwordResetController = require('../../controllers/developers/passwordResetController');
const validate = require('../../middleware/validate');
const { validateQuery, validateParams } = require('../../middleware/validate');
const {
    registerSchema,
    loginSchema,
    verificationTokenSchema,
    resendVerificationSchema,
    emailLoginRequestSchema,
    emailLoginExchangeSchema,
    emailLoginOtpSchema,
} = require('../../validators/developer/authValidator');
const {
    forgotPasswordSchema,
    resetPasswordSchema,
    forgotPasswordOtpSchema,
    verifyPasswordResetOtpSchema,
} = require('../../validators/developer/passwordResetValidator');
const {emptyBodySchema} = require('../../validators/commonValidator');
const {
    accountCreateSchema,
    accountUpdateSchema,
    accountDeleteSchema,
    accountIdParamsSchema,
} = require('../../validators/developer/accountValidator');

router.post('/register', authAttemptLimiter, validate(registerSchema), developerController.register);
router.post('/login', authAttemptLimiter, validate(loginSchema), developerController.login);
router.post('/login-link', authAttemptLimiter, validate(emailLoginRequestSchema), developerController.requestEmailLogin);
router.post('/email-login/exchange', authAttemptLimiter, validate(emailLoginExchangeSchema), developerController.exchangeEmailLogin);
router.post('/email-login/verify-otp', authAttemptLimiter, validate(emailLoginOtpSchema), developerController.verifyEmailLoginOtp);
router.post('/forgot-password', passwordResetRequestLimiter, validate(forgotPasswordSchema), passwordResetController.forgotPassword);
router.post('/reset-password', passwordResetCompleteLimiter, validate(resetPasswordSchema), passwordResetController.resetPassword);
router.post('/send-otp', passwordResetRequestLimiter, validate(forgotPasswordOtpSchema), passwordResetController.forgotPasswordOtp);
router.post('/verify-otp', passwordResetCompleteLimiter, validate(verifyPasswordResetOtpSchema), passwordResetController.verifyOtp);
router.post('/api-keys', isLogin, requireRole('DEVELOPER'), validate(emptyBodySchema), developerController.createApiKey);

// Developer account CRUD. Non-privileged users are restricted to their own
// account by the service; role changes are intentionally not accepted.
router.post('/accounts', isLogin, requirePermission('create'), validate(accountCreateSchema), developerController.createAccount);
router.get('/accounts', isLogin, requirePermission('read'), developerController.listAccounts);
router.get('/accounts/:id', isLogin, requirePermission('read'), validateParams(accountIdParamsSchema), developerController.getAccount);
router.patch('/accounts/:id', isLogin, requirePermission('update'), validateParams(accountIdParamsSchema), validate(accountUpdateSchema), developerController.updateAccount);
router.delete('/accounts/:id', isLogin, requirePermission('delete'), validateParams(accountIdParamsSchema), validate(accountDeleteSchema), developerController.deleteAccount);

// Standard Developer profile endpoints.
router.get('/profile/me', isLogin, requirePermission('read'), developerController.getProfile);
router.put('/profile', isLogin, requirePermission('update'), validate(accountUpdateSchema), developerController.updateProfile);
router.put('/profile/avatar', isLogin, requirePermission('update'), avatarUpload, developerController.updateAvatar);
router.delete('/profile/avatar', isLogin, requirePermission('delete'), validate(emptyBodySchema), developerController.deleteAvatar);

// Verification routes
router.get('/verify-email', validateQuery(verificationTokenSchema), developerController.verifyEmail);
router.get('/verify-link-email', validateQuery(verificationTokenSchema), developerController.verifyEmail);
router.post('/verify-email', validate(verificationTokenSchema), developerController.verifyEmail);

// Resend verification routes
router.post('/resend-verification', validate(resendVerificationSchema), developerController.resendVerification);
router.post('/resend-verification-link', validate(resendVerificationSchema), developerController.resendVerification);
router.get('/resend-verification', validateQuery(resendVerificationSchema), developerController.resendVerification);
router.get('/resend-verification-link', validateQuery(resendVerificationSchema), developerController.resendVerification);

// Logout routes
router.delete('/logout', isLogin, validate(emptyBodySchema), developerController.logout);

module.exports = router;

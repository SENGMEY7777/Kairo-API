const router = require('express').Router();

const authController = require('../../controllers/admins/authController');
const isLogin = require('../../middleware/authenticate');
const requireRole = require('../../middleware/authorize');
const validate = require('../../middleware/validate');
const {
    authAttemptLimiter,
    passwordResetRequestLimiter,
    passwordResetCompleteLimiter,
} = require('../../middleware/rateLimiters');
const passwordResetController = require('../../controllers/developers/passwordResetController');
const { loginSchema } = require('../../validators/admin/authValidator');
const {
    forgotPasswordSchema,
    resetPasswordSchema,
    forgotPasswordOtpSchema,
    verifyPasswordResetOtpSchema,
} = require('../../validators/developer/passwordResetValidator');
const { emptyBodySchema } = require('../../validators/commonValidator');

router.post('/login', authAttemptLimiter, validate(loginSchema), authController.login);
router.post('/forgot-password', passwordResetRequestLimiter, validate(forgotPasswordSchema), passwordResetController.forgotPassword);
router.post('/reset-password', passwordResetCompleteLimiter, validate(resetPasswordSchema), passwordResetController.resetPassword);
router.post('/send-otp', passwordResetRequestLimiter, validate(forgotPasswordOtpSchema), passwordResetController.forgotPasswordOtp);
router.post('/verify-otp', passwordResetCompleteLimiter, validate(verifyPasswordResetOtpSchema), passwordResetController.verifyOtp);
router.post('/api-keys', isLogin, requireRole('ADMIN', 'OPERATOR'), validate(emptyBodySchema), authController.createApiKey);
router.delete('/logout', isLogin, validate(emptyBodySchema), authController.logout);

module.exports = router;

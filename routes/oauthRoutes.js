'use strict';

const router = require('express').Router();
const googleOAuthController = require('../controllers/auth/googleOAuthController');

router.get('/google', googleOAuthController.start);
router.get('/google/callback', googleOAuthController.callback);
router.post('/google/exchange', googleOAuthController.exchange);

module.exports = router;

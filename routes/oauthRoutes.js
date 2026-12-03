'use strict';

const router = require('express').Router();
const googleOAuthController = require('../controllers/auth/googleOAuthController');
const githubOAuthController = require('../controllers/auth/githubOAuthController');

router.get('/google', googleOAuthController.start);
router.get('/google/callback', googleOAuthController.callback);
router.post('/google/exchange', googleOAuthController.exchange);
router.get('/github', githubOAuthController.start);
router.get('/github/callback', githubOAuthController.callback);
router.post('/github/exchange', githubOAuthController.exchange);

module.exports = router;

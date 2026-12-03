'use strict';

const router = require('express').Router();

const userController = require('../../controllers/admins/userController');
const isLogin = require('../../middleware/authenticate');
const requireRole = require('../../middleware/authorize');

router.get('/users', isLogin, requireRole('ADMIN', 'OPERATOR'), userController.listUsers);

module.exports = router;

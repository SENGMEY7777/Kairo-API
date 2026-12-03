'use strict';

const userService = require('../../services/admins/userService');
const sendResponse = require('../../utils/responseHelper');

const listUsers = async (req, res, next) => {
    try {
        const users = await userService.listUsers();
        return sendResponse(res, 200, true, 'Users retrieved successfully', users);
    } catch (error) {
        return next(error);
    }
};

module.exports = {
    listUsers,
};

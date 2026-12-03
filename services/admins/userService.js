'use strict';

const userModel = require('../../models/admins/userModel');

const listUsers = async (pagination) => userModel.listUsers(pagination);

module.exports = {
    listUsers,
};

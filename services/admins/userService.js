'use strict';

const userModel = require('../../models/admins/userModel');

const listUsers = async () => userModel.listUsers();

module.exports = {
    listUsers,
};

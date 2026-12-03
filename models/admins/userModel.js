'use strict';

const pool = require('../../configs/db');

const listUsers = async () => {
    const [rows] = await pool.query(
        `SELECT id, full_name, email, phone_number, gender, avatar_url, role,
                is_active, is_verified, created_at, updated_at
         FROM users
         WHERE role = 'DEVELOPER'
           AND deleted_at IS NULL
         ORDER BY created_at DESC`,
    );

    return rows;
};

module.exports = {
    listUsers,
};

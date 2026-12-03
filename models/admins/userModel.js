'use strict';

const pool = require('../../configs/db');

const listUsers = async ({page = 1, limit = 10} = {}) => {
    const offset = (page - 1) * limit;
    const [summaryRows] = await pool.query(
        `SELECT COUNT(*) AS total,
                SUM(is_active = 1) AS active,
                SUM(is_verified = 1) AS verified,
                SUM(phone_number IS NULL OR phone_number = '' OR gender IS NULL OR gender = '') AS incomplete
         FROM users
         WHERE role IN ('DEVELOPER', 'OPERATOR', 'VIEWER')
           AND deleted_at IS NULL`,
    );

    const [pagedRows] = await pool.query(
        `SELECT id, full_name, email, phone_number, gender, avatar_url, role,
                is_active, is_verified, created_at, updated_at
         FROM users
         WHERE role IN ('DEVELOPER', 'OPERATOR', 'VIEWER')
           AND deleted_at IS NULL
         ORDER BY created_at DESC
         LIMIT ? OFFSET ?`,
        [limit, offset],
    );

    return {
        rows: pagedRows,
        total: Number(summaryRows[0]?.total || 0),
        stats: {
            active: Number(summaryRows[0]?.active || 0),
            verified: Number(summaryRows[0]?.verified || 0),
            incomplete: Number(summaryRows[0]?.incomplete || 0),
        },
    };
};

module.exports = {
    listUsers,
};

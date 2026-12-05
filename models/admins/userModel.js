'use strict';

const pool = require('../../configs/db');
const {
    ensureLoginLogsTable,
    getLocalDayRange,
} = require('../auth/loginActivityModel');

const listUsers = async ({page = 1, limit = 10, tzOffset} = {}) => {
    const offset = (page - 1) * limit;
    const { dayStart, dayEnd } = getLocalDayRange(tzOffset);

    await ensureLoginLogsTable();

    const [summaryRows] = await pool.query(
        `SELECT COUNT(*) AS total,
                SUM(is_active = 1) AS active,
                SUM(is_verified = 1) AS verified,
                SUM(phone_number IS NULL OR phone_number = '' OR gender IS NULL OR gender = '') AS incomplete,
                SUM(created_at >= ? AND created_at < ?) AS new_users_today,
                SUM(last_login_at >= ? AND last_login_at < ?) AS last_login_today
         FROM users
         WHERE role IN ('DEVELOPER', 'OPERATOR', 'VIEWER')
           AND deleted_at IS NULL`,
        [dayStart, dayEnd, dayStart, dayEnd],
    );

    const [loginRows] = await pool.query(
        `SELECT SUM(l.status = 'SUCCESS') AS logins_today,
                COUNT(DISTINCT CASE WHEN l.status = 'SUCCESS' THEN l.user_id END) AS unique_users_today,
                SUM(l.status = 'SUCCESS' AND l.auth_method IN ('GOOGLE', 'GITHUB')) AS oauth_logins_today,
                SUM(l.status = 'SUCCESS' AND l.auth_method IN ('PASSWORD', 'EMAIL_OTP', 'EMAIL_LINK')) AS email_logins_today,
                SUM(l.status = 'FAILED') AS failed_logins_today
         FROM user_login_logs l
         LEFT JOIN users u ON u.id = l.user_id
         WHERE l.created_at >= ?
           AND l.created_at < ?
           AND (l.user_id IS NULL OR (u.role IN ('DEVELOPER', 'OPERATOR', 'VIEWER') AND u.deleted_at IS NULL))`,
        [dayStart, dayEnd],
    );

    const [pagedRows] = await pool.query(
        `SELECT id, full_name, email, phone_number, gender, avatar_url, role,
                is_active, is_verified, last_login_at, last_login_ip, created_at, updated_at
         FROM users
         WHERE role IN ('DEVELOPER', 'OPERATOR', 'VIEWER')
           AND deleted_at IS NULL
         ORDER BY created_at DESC
         LIMIT ? OFFSET ?`,
        [limit, offset],
    );

    const summary = summaryRows[0] || {};
    const loginStats = loginRows[0] || {};
    const loggedInToday = Math.max(
        Number(summary.last_login_today || 0),
        Number(loginStats.unique_users_today || 0),
    );
    const loginsToday = Math.max(
        loggedInToday,
        Number(loginStats.logins_today || 0),
    );

    return {
        rows: pagedRows,
        total: Number(summary.total || 0),
        stats: {
            active: Number(summary.active || 0),
            verified: Number(summary.verified || 0),
            incomplete: Number(summary.incomplete || 0),
            loggedInToday,
            loginsToday,
            oauthLoginsToday: Number(loginStats.oauth_logins_today || 0),
            emailLoginsToday: Number(loginStats.email_logins_today || 0),
            newUsersToday: Number(summary.new_users_today || 0),
            failedLoginsToday: Number(loginStats.failed_logins_today || 0),
        },
    };
};

module.exports = {
    listUsers,
};

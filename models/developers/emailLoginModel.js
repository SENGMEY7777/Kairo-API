'use strict';

const pool = require('../../configs/db');

const queryWithTimeout = (connection, sql, values = []) => connection.query({
    sql,
    values,
    timeout: pool.queryTimeout || 10000,
});

const findUserByEmail = async (email) => {
    const [rows] = await pool.query(
        `SELECT id, email, full_name, role, token_version, is_active, is_verified,
                created_at, updated_at
         FROM users
         WHERE email = ?
           AND deleted_at IS NULL
         LIMIT 1`,
        [email],
    );

    return rows[0] || null;
};

const createLoginToken = async ({
    id,
    userId,
    tokenHash,
    expiresAt,
    requestedIp = null,
    userAgent = null,
}) => {
    const connection = await pool.getConnection();

    try {
        await connection.beginTransaction();
        await queryWithTimeout(
            connection,
            `UPDATE email_login_tokens
             SET used_at = CURRENT_TIMESTAMP(3)
             WHERE user_id = ?
               AND used_at IS NULL`,
            [userId],
        );
        await queryWithTimeout(
            connection,
            `INSERT INTO email_login_tokens
                (id, user_id, token_hash, expires_at, requested_ip, user_agent)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [id, userId, tokenHash, expiresAt, requestedIp, userAgent],
        );
        await connection.commit();
    } catch (error) {
        await connection.rollback();
        throw error;
    } finally {
        connection.release();
    }
};

const revokeLoginToken = async (tokenHash) => {
    await pool.query(
        `UPDATE email_login_tokens
         SET used_at = CURRENT_TIMESTAMP(3)
         WHERE token_hash = ?
           AND used_at IS NULL`,
        [tokenHash],
    );
};

const consumeLoginToken = async (tokenHash) => {
    const connection = await pool.getConnection();

    try {
        await connection.beginTransaction();
        const [rows] = await queryWithTimeout(
            connection,
            `SELECT t.id AS token_id, t.user_id, t.expires_at,
                    u.id AS id, u.email, u.full_name, u.phone_number, u.gender,
                    u.avatar_url, u.role, u.token_version, u.is_active,
                    u.is_verified, u.created_at, u.updated_at
             FROM email_login_tokens t
             INNER JOIN users u ON u.id = t.user_id
             WHERE t.token_hash = ?
               AND t.used_at IS NULL
               AND u.deleted_at IS NULL
             LIMIT 1
             FOR UPDATE`,
            [tokenHash],
        );

        const record = rows[0] || null;
        if (!record || new Date(record.expires_at).getTime() <= Date.now()) {
            await connection.rollback();
            return null;
        }

        await queryWithTimeout(
            connection,
            `UPDATE email_login_tokens
             SET used_at = CURRENT_TIMESTAMP(3)
             WHERE id = ?
               AND used_at IS NULL`,
            [record.token_id],
        );
        await connection.commit();

        return record;
    } catch (error) {
        await connection.rollback();
        throw error;
    } finally {
        connection.release();
    }
};

module.exports = {
    findUserByEmail,
    createLoginToken,
    revokeLoginToken,
    consumeLoginToken,
};

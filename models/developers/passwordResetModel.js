'use strict';

const crypto = require('node:crypto');
const pool = require('../../configs/db');

const queryWithTimeout = (connection, sql, values = []) => connection.query({
    sql,
    values,
    timeout: pool.queryTimeout || 10000,
});

const findUserByEmail = async (email) => {
    const [rows] = await pool.query(
        `SELECT id, email, full_name, role, is_active, deleted_at
         FROM users
         WHERE email = ?
           AND deleted_at IS NULL
         LIMIT 1`,
        [email],
    );

    return rows[0] || null;
};

const createPasswordResetToken = async ({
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
            `UPDATE password_reset_tokens
             SET used_at = CURRENT_TIMESTAMP(3)
             WHERE user_id = ?
               AND used_at IS NULL`,
            [userId],
        );
        await queryWithTimeout(
            connection,
            `INSERT INTO password_reset_tokens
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

const revokePasswordResetToken = async (tokenHash) => {
    await pool.query(
        `UPDATE password_reset_tokens
         SET used_at = CURRENT_TIMESTAMP(3)
         WHERE token_hash = ?
           AND used_at IS NULL`,
        [tokenHash],
    );
};

const createPasswordResetOtp = async ({
    id,
    userId,
    otpHash,
    expiresAt,
    requestedIp = null,
    userAgent = null,
}) => {
    const connection = await pool.getConnection();

    try {
        await connection.beginTransaction();
        await queryWithTimeout(
            connection,
            `UPDATE password_reset_otps
             SET used_at = CURRENT_TIMESTAMP(3)
             WHERE user_id = ?
               AND used_at IS NULL`,
            [userId],
        );
        await queryWithTimeout(
            connection,
            `INSERT INTO password_reset_otps
                (id, user_id, otp_hash, expires_at, requested_ip, user_agent)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [id, userId, otpHash, expiresAt, requestedIp, userAgent],
        );
        await connection.commit();
    } catch (error) {
        await connection.rollback();
        throw error;
    } finally {
        connection.release();
    }
};

const revokePasswordResetOtp = async (otpHash) => {
    await pool.query(
        `UPDATE password_reset_otps
         SET used_at = CURRENT_TIMESTAMP(3)
         WHERE otp_hash = ?
           AND used_at IS NULL`,
        [otpHash],
    );
};

const verifyPasswordResetOtp = async ({
    email,
    otpHash,
    grantId,
    grantHash,
    grantExpiresAt,
    requestedIp = null,
    userAgent = null,
    maxAttempts = 5,
}) => {
    const connection = await pool.getConnection();

    try {
        await connection.beginTransaction();
        const [rows] = await queryWithTimeout(
            connection,
            `SELECT pro.id AS otp_id,
                    pro.otp_hash,
                    pro.attempts,
                    u.id,
                    u.email,
                    u.full_name,
                    u.role,
                    u.is_active,
                    u.deleted_at
             FROM password_reset_otps AS pro
             INNER JOIN users AS u ON u.id = pro.user_id
             WHERE u.email = ?
               AND pro.used_at IS NULL
               AND pro.expires_at > CURRENT_TIMESTAMP(3)
               AND u.is_active = 1
               AND u.deleted_at IS NULL
             ORDER BY pro.created_at DESC
             LIMIT 1
             FOR UPDATE`,
            [email],
        );

        const resetOtp = rows[0];
        if (!resetOtp) {
            await connection.rollback();
            return null;
        }

        if (Number(resetOtp.attempts) >= maxAttempts) {
            await queryWithTimeout(
                connection,
                `UPDATE password_reset_otps
                 SET used_at = CURRENT_TIMESTAMP(3)
                 WHERE id = ?
                   AND used_at IS NULL`,
                [resetOtp.otp_id],
            );
            await connection.commit();
            return null;
        }

        const expectedHash = Buffer.from(resetOtp.otp_hash, 'hex');
        const receivedHash = Buffer.from(otpHash, 'hex');
        const isValid = expectedHash.length === receivedHash.length
            && crypto.timingSafeEqual(expectedHash, receivedHash);

        if (!isValid) {
            const nextAttempts = Number(resetOtp.attempts) + 1;
            await queryWithTimeout(
                connection,
                `UPDATE password_reset_otps
                 SET attempts = ?,
                     used_at = CASE WHEN ? >= ? THEN CURRENT_TIMESTAMP(3) ELSE used_at END
                 WHERE id = ?
                   AND used_at IS NULL`,
                [nextAttempts, nextAttempts, maxAttempts, resetOtp.otp_id],
            );
            await connection.commit();
            return null;
        }

        await queryWithTimeout(
            connection,
            `UPDATE password_reset_otps
             SET used_at = CURRENT_TIMESTAMP(3)
             WHERE id = ?
               AND used_at IS NULL`,
            [resetOtp.otp_id],
        );
        await queryWithTimeout(
            connection,
            `UPDATE password_reset_tokens
             SET used_at = CURRENT_TIMESTAMP(3)
             WHERE user_id = ?
               AND used_at IS NULL`,
            [resetOtp.id],
        );
        await queryWithTimeout(
            connection,
            `INSERT INTO password_reset_tokens
                (id, user_id, token_hash, expires_at, requested_ip, user_agent)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [grantId, resetOtp.id, grantHash, grantExpiresAt, requestedIp, userAgent],
        );

        await connection.commit();
        return resetOtp;
    } catch (error) {
        await connection.rollback();
        throw error;
    } finally {
        connection.release();
    }
};

const consumePasswordResetOtp = async ({ email, otpHash, passwordHash, maxAttempts = 5 }) => {
    const connection = await pool.getConnection();

    try {
        await connection.beginTransaction();
        const [rows] = await queryWithTimeout(
            connection,
            `SELECT pro.id AS otp_id,
                    pro.otp_hash,
                    pro.attempts,
                    u.id,
                    u.email,
                    u.full_name,
                    u.role,
                    u.is_active,
                    u.deleted_at
             FROM password_reset_otps AS pro
             INNER JOIN users AS u ON u.id = pro.user_id
             WHERE u.email = ?
               AND pro.used_at IS NULL
               AND pro.expires_at > CURRENT_TIMESTAMP(3)
               AND u.is_active = 1
               AND u.deleted_at IS NULL
             ORDER BY pro.created_at DESC
             LIMIT 1
             FOR UPDATE`,
            [email],
        );

        const resetOtp = rows[0];
        if (!resetOtp) {
            await connection.rollback();
            return null;
        }

        if (Number(resetOtp.attempts) >= maxAttempts) {
            await queryWithTimeout(
                connection,
                `UPDATE password_reset_otps
                 SET used_at = CURRENT_TIMESTAMP(3)
                 WHERE id = ?
                   AND used_at IS NULL`,
                [resetOtp.otp_id],
            );
            await connection.commit();
            return null;
        }

        const expectedHash = Buffer.from(resetOtp.otp_hash, 'hex');
        const receivedHash = Buffer.from(otpHash, 'hex');
        const isValid = expectedHash.length === receivedHash.length
            && crypto.timingSafeEqual(expectedHash, receivedHash);

        if (!isValid) {
            const nextAttempts = Number(resetOtp.attempts) + 1;
            await queryWithTimeout(
                connection,
                `UPDATE password_reset_otps
                 SET attempts = ?,
                     used_at = CASE WHEN ? >= ? THEN CURRENT_TIMESTAMP(3) ELSE used_at END
                 WHERE id = ?
                   AND used_at IS NULL`,
                [nextAttempts, nextAttempts, maxAttempts, resetOtp.otp_id],
            );
            await connection.commit();
            return null;
        }

        const [userUpdate] = await queryWithTimeout(
            connection,
            `UPDATE users
             SET password_hash = ?,
                 token_version = token_version + 1
             WHERE id = ?
               AND is_active = 1
               AND deleted_at IS NULL`,
            [passwordHash, resetOtp.id],
        );

        if (userUpdate.affectedRows !== 1) {
            await connection.rollback();
            return null;
        }

        await queryWithTimeout(
            connection,
            `UPDATE password_reset_otps
             SET used_at = CURRENT_TIMESTAMP(3)
             WHERE user_id = ?
               AND used_at IS NULL`,
            [resetOtp.id],
        );
        await queryWithTimeout(
            connection,
            `UPDATE password_reset_tokens
             SET used_at = CURRENT_TIMESTAMP(3)
             WHERE user_id = ?
               AND used_at IS NULL`,
            [resetOtp.id],
        );

        await connection.commit();
        return resetOtp;
    } catch (error) {
        await connection.rollback();
        throw error;
    } finally {
        connection.release();
    }
};

const consumePasswordResetToken = async ({ tokenHash, passwordHash }) => {
    const connection = await pool.getConnection();

    try {
        await connection.beginTransaction();
        const [rows] = await queryWithTimeout(
            connection,
            `SELECT prt.id AS reset_token_id,
                    u.id,
                    u.email,
                    u.full_name,
                    u.role,
                    u.is_active,
                    u.deleted_at
             FROM password_reset_tokens AS prt
             INNER JOIN users AS u ON u.id = prt.user_id
             WHERE prt.token_hash = ?
               AND prt.used_at IS NULL
               AND prt.expires_at > CURRENT_TIMESTAMP(3)
               AND u.is_active = 1
               AND u.deleted_at IS NULL
             LIMIT 1
             FOR UPDATE`,
            [tokenHash],
        );

        const resetToken = rows[0];
        if (!resetToken) {
            await connection.rollback();
            return null;
        }

        const [userUpdate] = await queryWithTimeout(
            connection,
            `UPDATE users
             SET password_hash = ?,
                 token_version = token_version + 1
             WHERE id = ?
               AND is_active = 1
               AND deleted_at IS NULL`,
            [passwordHash, resetToken.id],
        );

        if (userUpdate.affectedRows !== 1) {
            await connection.rollback();
            return null;
        }

        await queryWithTimeout(
            connection,
            `UPDATE password_reset_tokens
             SET used_at = CURRENT_TIMESTAMP(3)
             WHERE id = ?
               AND used_at IS NULL`,
            [resetToken.reset_token_id],
        );

        // A password reset revokes every other outstanding reset link for the account.
        await queryWithTimeout(
            connection,
            `UPDATE password_reset_tokens
             SET used_at = CURRENT_TIMESTAMP(3)
             WHERE user_id = ?
               AND used_at IS NULL`,
            [resetToken.id],
        );

        await connection.commit();
        return resetToken;
    } catch (error) {
        await connection.rollback();
        throw error;
    } finally {
        connection.release();
    }
};

module.exports = {
    findUserByEmail,
    createPasswordResetToken,
    revokePasswordResetToken,
    consumePasswordResetToken,
    createPasswordResetOtp,
    revokePasswordResetOtp,
    verifyPasswordResetOtp,
    consumePasswordResetOtp,
};

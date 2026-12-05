'use strict';

const crypto = require('node:crypto');
const pool = require('../../configs/db');

let ensurePromise = null;

const ensureLoginLogsTable = async () => {
    if (!ensurePromise) {
        ensurePromise = pool.query(`
            CREATE TABLE IF NOT EXISTS user_login_logs (
              id          CHAR(36)     NOT NULL,
              user_id     CHAR(36)     NULL,
              email       VARCHAR(191) NULL,
              auth_method ENUM('PASSWORD', 'EMAIL_OTP', 'EMAIL_LINK', 'GOOGLE', 'GITHUB') NOT NULL DEFAULT 'PASSWORD',
              status      ENUM('SUCCESS', 'FAILED') NOT NULL DEFAULT 'SUCCESS',
              ip_address  VARCHAR(45)  NULL,
              user_agent  VARCHAR(512) NULL,
              created_at  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,

              PRIMARY KEY (id),
              KEY idx_user_login_logs_day_status (created_at, status),
              KEY idx_user_login_logs_user (user_id, created_at DESC)
            ) ENGINE = InnoDB ROW_FORMAT = DYNAMIC;
        `).catch((error) => {
            ensurePromise = null;
            throw error;
        });
    }

    return ensurePromise;
};

const getLocalDayRange = (tzOffsetMinutes) => {
    const parsedOffset = Number(tzOffsetMinutes);
    const effectiveOffset = Number.isFinite(parsedOffset)
        && parsedOffset >= -840
        && parsedOffset <= 840
        ? Math.trunc(parsedOffset)
        : new Date().getTimezoneOffset();

    const offsetMs = effectiveOffset * 60 * 1000;
    const shiftedNow = new Date(Date.now() - offsetMs);
    const shiftedMidnightMs = Date.UTC(
        shiftedNow.getUTCFullYear(),
        shiftedNow.getUTCMonth(),
        shiftedNow.getUTCDate(),
    );
    const dayStart = new Date(shiftedMidnightMs + offsetMs);
    const dayEnd = new Date(dayStart.getTime() + 24 * 60 * 60 * 1000);

    return { dayStart, dayEnd };
};

const recordLoginEvent = async ({
    userId = null,
    email = null,
    authMethod = 'PASSWORD',
    status = 'SUCCESS',
    ipAddress = null,
    userAgent = null,
} = {}) => {
    try {
        await ensureLoginLogsTable();

        const normalizedIp = ipAddress ? String(ipAddress).slice(0, 45) : null;
        const normalizedAgent = userAgent ? String(userAgent).slice(0, 512) : null;
        const normalizedEmail = email ? String(email).trim().toLowerCase().slice(0, 191) : null;

        await pool.query(
            `INSERT INTO user_login_logs (
                id, user_id, email, auth_method, status, ip_address, user_agent
            ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [
                crypto.randomUUID(),
                userId || null,
                normalizedEmail,
                authMethod,
                status,
                normalizedIp,
                normalizedAgent,
            ],
        );

        if (status === 'SUCCESS' && userId) {
            await pool.query(
                `UPDATE users
                 SET last_login_at = CURRENT_TIMESTAMP,
                     last_login_ip = ?
                 WHERE id = ?`,
                [normalizedIp, userId],
            );
        }
    } catch (error) {
        console.warn('[LoginActivity] Unable to record login event:', error.message);
    }
};

module.exports = {
    ensureLoginLogsTable,
    getLocalDayRange,
    recordLoginEvent,
};

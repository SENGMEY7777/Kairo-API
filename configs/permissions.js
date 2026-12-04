'use strict';

const ROLES = Object.freeze({
    ADMIN: 'ADMIN',
    OPERATOR: 'OPERATOR',
    DEVELOPER: 'DEVELOPER',
    VIEWER: 'VIEWER',
});

const PRIVILEGED_ROLES = Object.freeze([ROLES.ADMIN, ROLES.OPERATOR]);

const ACTIONS = Object.freeze({
    CREATE: 'create',
    READ: 'read',
    UPDATE: 'update',
    DELETE: 'delete',
});

// A limited delete is intentionally allowed for developers only on resources
// they already own. Ownership is enforced by the resource service/model.
const ROLE_PERMISSIONS = Object.freeze({
    [ROLES.ADMIN]: Object.freeze({
        [ACTIONS.CREATE]: true,
        [ACTIONS.READ]: true,
        [ACTIONS.UPDATE]: true,
        [ACTIONS.DELETE]: true,
    }),
    [ROLES.OPERATOR]: Object.freeze({
        [ACTIONS.CREATE]: true,
        [ACTIONS.READ]: true,
        [ACTIONS.UPDATE]: true,
        [ACTIONS.DELETE]: true,
    }),
    [ROLES.DEVELOPER]: Object.freeze({
        [ACTIONS.CREATE]: true,
        [ACTIONS.READ]: true,
        [ACTIONS.UPDATE]: true,
        [ACTIONS.DELETE]: 'limited',
    }),
    [ROLES.VIEWER]: Object.freeze({
        [ACTIONS.CREATE]: false,
        [ACTIONS.READ]: true,
        [ACTIONS.UPDATE]: false,
        [ACTIONS.DELETE]: false,
    }),
});

const normalizeRole = (role) => String(role || '').trim().toUpperCase();
const isPrivilegedRole = (role) => PRIVILEGED_ROLES.includes(normalizeRole(role));
const normalizeAction = (action) => String(action || '').trim().toLowerCase();

const getPermission = (role, action) => (
    ROLE_PERMISSIONS[normalizeRole(role)]?.[normalizeAction(action)] || false
);

const hasPermission = (role, action) => Boolean(getPermission(role, action));

module.exports = {
    ACTIONS,
    ROLES,
    PRIVILEGED_ROLES,
    ROLE_PERMISSIONS,
    getPermission,
    hasPermission,
    isPrivilegedRole,
    normalizeRole,
};

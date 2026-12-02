const sendResponse = require('../utils/responseHelper');
const { hasPermission, normalizeRole } = require('../configs/permissions');

const requireRole = (...allowedRoles) => (req, res, next) => {
    const userRole = normalizeRole(req.user?.role);
    const normalizedAllowedRoles = allowedRoles.map((role) => String(role).trim().toUpperCase());

    if (!req.user || !normalizedAllowedRoles.includes(userRole)) {
        return sendResponse(res, 403, false, 'You do not have permission to access this resource', null, {
            code: 'FORBIDDEN',
        });
    }

    return next();
};

const requirePermission = (action) => (req, res, next) => {
    if (!req.user || !hasPermission(req.user.role, action)) {
        return sendResponse(res, 403, false, 'You do not have permission to perform this action', null, {
            code: 'FORBIDDEN',
            action,
        });
    }

    return next();
};

module.exports = requireRole;
module.exports.requirePermission = requirePermission;

'use strict';

const userService = require('../../services/admins/userService');
const sendResponse = require('../../utils/responseHelper');

const listUsers = async (req, res, next) => {
    try {
        const requestedPage = Number.parseInt(req.query?.page, 10);
        const page = Number.isInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1;
        const tzOffset = req.query?.tzOffset;
        const limit = 10;
        let result = await userService.listUsers({page, limit, tzOffset});
        const totalPages = Math.max(1, Math.ceil(result.total / limit));
        const effectivePage = Math.min(page, totalPages);

        if (effectivePage !== page) {
            result = await userService.listUsers({page: effectivePage, limit, tzOffset});
        }
4
        return sendResponse(res, 200, true, 'Users retrieved successfully', result.rows, null, {
            page: effectivePage,
            limit,
            total: result.total,
            totalPages,
            hasNextPage: effectivePage < totalPages,
            hasPreviousPage: effectivePage > 1,
            stats: result.stats,
        });
    } catch (error) {
        return next(error);
    }
};

module.exports = {
    listUsers,
};

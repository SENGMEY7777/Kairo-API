'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const dbPool = require('../configs/db');
const { isPrivilegedRole } = require('../configs/permissions');
const workflowController = require('../controllers/workflow/workflowController');

test.after(async () => {
    await dbPool.end();
});

const createMockResponse = () => ({
    statusCode: null,
    body: null,
    status(code) {
        this.statusCode = code;
        return this;
    },
    json(payload) {
        this.body = payload;
        return this;
    },
    getHeader() {
        return null;
    },
});

const withMockPool = async (handler, fn) => {
    const originalQuery = dbPool.query.bind(dbPool);
    const originalGetConnection = dbPool.getConnection.bind(dbPool);
    const queries = [];

    dbPool.query = async (sql, params = []) => {
        queries.push({ sql, params });
        return handler(sql, params);
    };

    dbPool.getConnection = async () => ({
        beginTransaction: async () => {},
        query: async (sql, params = []) => {
            queries.push({ sql, params });
            return handler(sql, params);
        },
        commit: async () => {},
        rollback: async () => {},
        release: () => {},
    });

    try {
        return await fn(queries);
    } finally {
        dbPool.query = originalQuery;
        dbPool.getConnection = originalGetConnection;
    }
};

test('isPrivilegedRole identifies ADMIN and OPERATOR case-insensitively', () => {
    assert.equal(isPrivilegedRole('ADMIN'), true);
    assert.equal(isPrivilegedRole('admin'), true);
    assert.equal(isPrivilegedRole('OPERATOR'), true);
    assert.equal(isPrivilegedRole('DEVELOPER'), false);
    assert.equal(isPrivilegedRole('VIEWER'), false);
    assert.equal(isPrivilegedRole(''), false);
});

test('listRuns returns all users runs for ADMIN/OPERATOR and scopes DEVELOPER to own runs', async () => {
    const sampleRuns = [
        { id: 'run_1', user_id: 'dev_1', status: 'COMPLETED' },
        { id: 'run_2', user_id: 'dev_2', status: 'AWAITING_APPROVAL' },
    ];

    for (const role of ['ADMIN', 'OPERATOR']) {
        await withMockPool(async () => [sampleRuns], async (queries) => {
            const req = { user: { id: 'adm_1', role } };
            const res = createMockResponse();

            await workflowController.listRuns(req, res, (err) => { throw err; });

            assert.equal(res.statusCode, 200);
            assert.equal(res.body.data.length, 2);
            assert.equal(queries.length, 1);
            assert.equal(queries[0].sql.includes('WHERE er.user_id = ?'), false);
            assert.deepEqual(queries[0].params, []);
        });
    }

    await withMockPool(async () => [[sampleRuns[0]]], async (queries) => {
        const req = { user: { id: 'dev_1', role: 'DEVELOPER' } };
        const res = createMockResponse();

        await workflowController.listRuns(req, res, (err) => { throw err; });

        assert.equal(res.statusCode, 200);
        assert.equal(queries.length, 1);
        assert.equal(queries[0].sql.includes('WHERE er.user_id = ?'), true);
        assert.deepEqual(queries[0].params, ['dev_1']);
    });
});

test('getWorkflowRun allows ADMIN to read any run while DEVELOPER remains scoped by user_id', async () => {
    const runRow = { id: 'run_dev', user_id: 'dev_2', status: 'RUNNING' };

    await withMockPool(async (sql) => {
        if (sql.includes('FROM execution_runs')) return [[runRow]];
        return [[]];
    }, async (queries) => {
        const req = { user: { id: 'adm_1', role: 'ADMIN' }, params: { runId: 'run_dev' } };
        const res = createMockResponse();

        await workflowController.getWorkflowRun(req, res, (err) => { throw err; });

        assert.equal(res.statusCode, 200);
        assert.equal(res.body.data.id, 'run_dev');
        assert.equal(queries[0].sql.includes('AND user_id = ?'), false);
        assert.deepEqual(queries[0].params, ['run_dev']);
    });

    await withMockPool(async (sql) => {
        if (sql.includes('FROM execution_runs')) return [[runRow]];
        return [[]];
    }, async (queries) => {
        const req = { user: { id: 'dev_2', role: 'DEVELOPER' }, params: { runId: 'run_dev' } };
        const res = createMockResponse();

        await workflowController.getWorkflowRun(req, res, (err) => { throw err; });

        assert.equal(res.statusCode, 200);
        assert.equal(queries[0].sql.includes('AND user_id = ?'), true);
        assert.deepEqual(queries[0].params, ['run_dev', 'dev_2']);
    });
});

test('list workflows allows ADMIN across users while keeping DEVELOPER scoped', async () => {
    await withMockPool(async () => [[]], async (queries) => {
        const adminReq = { user: { id: 'adm_1', role: 'ADMIN' } };
        const adminRes = createMockResponse();
        await workflowController.list(adminReq, adminRes, (err) => { throw err; });

        assert.equal(adminRes.statusCode, 200);
        assert.equal(queries[0].sql.includes('AND user_id = ?'), false);
        assert.deepEqual(queries[0].params, []);
    });

    await withMockPool(async () => [[]], async (queries) => {
        const devReq = { user: { id: 'dev_1', role: 'DEVELOPER' } };
        const devRes = createMockResponse();
        await workflowController.list(devReq, devRes, (err) => { throw err; });

        assert.equal(devRes.statusCode, 200);
        assert.equal(queries[0].sql.includes('AND user_id = ?'), true);
        assert.deepEqual(queries[0].params, ['dev_1']);
    });
});

test('cancelWorkflow and deleteWorkflowRun lift user_id scope only for privileged roles', async () => {
    await withMockPool(async (sql) => {
        if (sql.includes('FOR UPDATE')) {
            return [[{ id: 'run_9', user_id: 'dev_3', status: 'RUNNING' }]];
        }
        if (sql.includes('FROM execution_runs')) {
            return [[{ id: 'run_9', user_id: 'dev_3', status: 'CANCELLED' }]];
        }
        return [{ affectedRows: 1 }];
    }, async (queries) => {
        const req = { user: { id: 'adm_1', role: 'ADMIN' }, params: { runId: 'run_9' }, app: { get: () => null } };
        const res = createMockResponse();

        await workflowController.cancelWorkflow(req, res, (err) => { throw err; });

        assert.equal(res.statusCode, 200);
        const approvalUpdate = queries.find((q) => q.sql.includes('UPDATE approval_requests'));
        assert.ok(approvalUpdate);
        assert.equal(approvalUpdate.params[1], 'adm_1');
        assert.equal(queries[0].sql.includes('AND user_id = ?'), false);
        assert.deepEqual(queries[0].params, ['run_9']);
    });

    await withMockPool(async (sql) => {
        if (sql.includes('SELECT id FROM execution_runs')) return [[{ id: 'run_9' }]];
        return [{ affectedRows: 1 }];
    }, async (queries) => {
        const devReq = { user: { id: 'dev_3', role: 'DEVELOPER' }, params: { runId: 'run_9' } };
        const devRes = createMockResponse();

        await workflowController.deleteWorkflowRun(devReq, devRes, (err) => { throw err; });

        assert.equal(devRes.statusCode, 200);
        assert.equal(queries[0].sql.includes('AND user_id = ?'), true);
        assert.deepEqual(queries[0].params, ['run_9', 'dev_3']);
    });
});

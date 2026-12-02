const test = require('node:test');
const assert = require('node:assert/strict');

const { getPermission, hasPermission } = require('../configs/permissions');
const requireRole = require('../middleware/authorize');
const { requirePermission } = require('../middleware/authorize');

test('developer has standard CRUD permissions with limited delete', () => {
    assert.equal(getPermission('DEVELOPER', 'create'), true);
    assert.equal(getPermission('DEVELOPER', 'read'), true);
    assert.equal(getPermission('DEVELOPER', 'update'), true);
    assert.equal(getPermission('DEVELOPER', 'delete'), 'limited');
    assert.equal(hasPermission('DEVELOPER', 'delete'), true);
});

test('viewer is read-only', () => {
    assert.equal(hasPermission('VIEWER', 'read'), true);
    assert.equal(hasPermission('VIEWER', 'create'), false);
    assert.equal(hasPermission('VIEWER', 'update'), false);
    assert.equal(hasPermission('VIEWER', 'delete'), false);
});

test('permission middleware rejects roles without the requested action', () => {
    const response = {
        statusCode: null,
        body: null,
        status(code) {
            this.statusCode = code;
            return this;
        },
        json(body) {
            this.body = body;
            return this;
        },
        getHeader() {
            return null;
        },
    };
    let called = false;

    requirePermission('create')(
        { user: { role: 'VIEWER' } },
        response,
        () => { called = true; },
    );

    assert.equal(called, false);
    assert.equal(response.statusCode, 403);
    assert.equal(response.body.error.code, 'FORBIDDEN');
});

test('role middleware remains compatible with existing role checks', () => {
    let called = false;
    requireRole('DEVELOPER')(
        { user: { role: 'developer' } },
        {},
        () => { called = true; },
    );
    assert.equal(called, true);
});

const test = require('node:test');
const assert = require('node:assert/strict');

const {
    accountCreateSchema,
    accountUpdateSchema,
    accountDeleteSchema,
} = require('../validators/developer/accountValidator');

const validPassword = 'StrongPass1!';

test('developer account create accepts only developer account fields', () => {
    const { error, value } = accountCreateSchema.validate({
        full_name: 'Developer User',
        email: 'developer@example.com',
        password: validPassword,
    });

    assert.equal(error, undefined);
    assert.equal(value.role, undefined);
});

test('developer account update accepts password changes for privileged callers', () => {
    const { error } = accountUpdateSchema.validate({ password: validPassword });
    assert.equal(error, undefined);
});

test('developer account update accepts standard profile email changes', () => {
    const { error } = accountUpdateSchema.validate({ email: 'new-developer@example.com' });
    assert.equal(error, undefined);
});

test('developer account deletion accepts an optional password confirmation field', () => {
    const { error } = accountDeleteSchema.validate({ currentPassword: validPassword });
    assert.equal(error, undefined);
});


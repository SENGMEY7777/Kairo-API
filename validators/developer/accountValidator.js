const Joi = require('joi');
const {
    email,
    fullName,
    password,
    phone,
    uuid,
} = require('../commonValidator');

const accountCreateSchema = Joi.object({
    full_name: fullName(),
    fullName: fullName(),
    email: email().required(),
    password: password().required(),
    phone_number: phone().allow(null, ''),
    phoneNumber: phone().allow(null, ''),
    gender: Joi.string().valid('MALE', 'FEMALE', 'OTHER').allow(null, ''),
})
    .xor('full_name', 'fullName')
    .unknown(false)
    .messages({
        'object.xor': 'Use exactly one of full_name or fullName',
    });

const accountUpdateSchema = Joi.object({
    full_name: fullName(),
    fullName: fullName(),
    email: email(),
    password: password(),
    currentPassword: password(),
    phone_number: phone().allow(null, ''),
    phoneNumber: phone().allow(null, ''),
    gender: Joi.string().valid('MALE', 'FEMALE', 'OTHER').allow(null, ''),
})
    .nand('full_name', 'fullName')
    .min(1)
    .unknown(false)
    .messages({
        'object.nand': 'Use only one of full_name or fullName',
    });

const accountDeleteSchema = Joi.object({
    currentPassword: password(),
}).unknown(false);

const accountIdParamsSchema = Joi.object({
    id: uuid().required(),
}).unknown(false);

module.exports = {
    accountCreateSchema,
    accountUpdateSchema,
    accountDeleteSchema,
    accountIdParamsSchema,
};

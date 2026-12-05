const crypto = require('crypto');
const developerModel = require('../../models/developers/developerModel');
const { recordLoginEvent } = require('../../models/auth/loginActivityModel');
const { sendVerificationEmail } = require('../../utils/mailService');
const { PASSWORD_REGEX } = require('../../validators/commonValidator');
const { hashPassword, verifyPassword } = require('../../utils/password');
const { deleteAvatar: deleteCloudinaryAvatar, uploadAvatar } = require('../../utils/cloudinary');

const isPrivilegedRole = (role) => ['ADMIN', 'OPERATOR'].includes(String(role || '').toUpperCase());

const accountNotFoundError = () => {
    const error = new Error('Developer account not found');
    error.code = 'DEVELOPER_NOT_FOUND';
    return error;
};

const forbiddenAccountError = () => {
    const error = new Error('You can only manage your own developer account');
    error.code = 'FORBIDDEN';
    error.statusCode = 403;
    return error;
};

const assertAccountAccess = (requester, accountId) => {
    if (!isPrivilegedRole(requester?.role) && String(requester?.id || requester?.sub) !== String(accountId)) {
        throw forbiddenAccountError();
    }
};

const publicAccount = (account) => {
    if (!account) return null;
    const { password_hash, avatar_public_id, ...safeAccount } = account;
    return safeAccount;
};

const createAccount = async (body) => {
    const email = String(body.email || '').trim().toLowerCase();
    const checkUser = await developerModel.findUserByEmail(email);
    if (checkUser) {
        const error = new Error('Email already exists');
        error.code = 'EMAIL_EXISTS';
        throw error;
    }

    const secureUserId = crypto.randomUUID();
    const rawPassword = body.password || '';

    if (!PASSWORD_REGEX.test(rawPassword)) {
        const error = new Error(
            'Password must be 8-128 characters and contain uppercase, lowercase, number, and one of @$!%*?&',
        );
        error.code = 'VALIDATION_ERROR';
        throw error;
    }

    const passwordHash = await hashPassword(rawPassword);
    const verificationToken = crypto.randomBytes(32).toString('hex');
    const verificationExpires = new Date(Date.now() + 24 * 60 * 60 * 1000);

    await developerModel.register({
        ...body,
        email,
    }, passwordHash, secureUserId, verificationToken, verificationExpires);

    const userName = body.full_name || body.fullName || 'Developer';
    await sendVerificationEmail(email, verificationToken, userName);

    return publicAccount({
        id: secureUserId,
        email,
        full_name: body.full_name || body.fullName,
        phone_number: body.phone_number || body.phoneNumber || null,
        gender: body.gender || null,
        avatar_url: body.avatar_url || body.avatarUrl || null,
        role: 'DEVELOPER',
        is_active: 1,
        is_verified: 0,
        created_at: new Date(),
        updated_at: new Date(),
    });
};

const register = async (body) => {
    return createAccount(body);
};

const listAccounts = async (requester) => {
    if (isPrivilegedRole(requester?.role)) {
        return (await developerModel.listDevelopers()).map(publicAccount);
    }

    const ownAccount = await developerModel.findDeveloperById(requester?.id || requester?.sub);
    return ownAccount ? [publicAccount(ownAccount)] : [];
};

const getAccount = async (accountId, requester) => {
    assertAccountAccess(requester, accountId);
    const account = await developerModel.findDeveloperById(accountId);
    if (!account) throw accountNotFoundError();
    return publicAccount(account);
};

const updateAccount = async (accountId, requester, body) => {
    assertAccountAccess(requester, accountId);
    const credentials = await developerModel.findDeveloperCredentialsById(accountId);
    if (!credentials) throw accountNotFoundError();

    const updates = {};
    if (body.full_name !== undefined) updates.fullName = body.full_name;
    if (body.fullName !== undefined) updates.fullName = body.fullName;
    if (body.phone_number !== undefined) updates.phoneNumber = body.phone_number || null;
    if (body.phoneNumber !== undefined) updates.phoneNumber = body.phoneNumber || null;
    if (body.gender !== undefined) updates.gender = body.gender || null;

    const nextEmail = body.email === undefined
        ? credentials.email
        : String(body.email).trim().toLowerCase();
    const emailChanged = nextEmail !== String(credentials.email || '').toLowerCase();
    if (emailChanged) {
        const existingUser = await developerModel.findUserByEmail(nextEmail);
        if (existingUser && String(existingUser.id) !== String(accountId)) {
            const error = new Error('Email already exists');
            error.code = 'EMAIL_EXISTS';
            throw error;
        }

        const verificationToken = crypto.randomBytes(32).toString('hex');
        updates.email = nextEmail;
        updates.verificationToken = verificationToken;
        updates.verificationExpires = new Date(Date.now() + 24 * 60 * 60 * 1000);
        updates.verificationEmail = {
            email: nextEmail,
            token: verificationToken,
        };
    }

    if (body.password !== undefined || emailChanged) {
        if (!isPrivilegedRole(requester?.role) && !body.currentPassword) {
            const error = new Error('Current password is required for this security-sensitive change');
            error.code = 'CURRENT_PASSWORD_REQUIRED';
            error.statusCode = 400;
            throw error;
        }

        const isPasswordValid = isPrivilegedRole(requester?.role)
            || await verifyPassword(body.currentPassword, credentials.password_hash);
        if (!isPasswordValid) {
            const error = new Error('Current password is invalid');
            error.code = 'INVALID_CURRENT_PASSWORD';
            error.statusCode = 401;
            throw error;
        }
        if (body.password !== undefined) {
            updates.passwordHash = await hashPassword(body.password);
        }
    }

    if (!Object.keys(updates).length) {
        const error = new Error('At least one account field must be provided');
        error.code = 'VALIDATION_ERROR';
        throw error;
    }

    const verificationEmail = updates.verificationEmail;
    delete updates.verificationEmail;
    await developerModel.updateDeveloperAccount(accountId, updates);

    if (verificationEmail) {
        const account = await developerModel.findDeveloperById(accountId);
        await sendVerificationEmail(
            verificationEmail.email,
            verificationEmail.token,
            account?.full_name || 'Developer',
        );
    }

    return getAccount(accountId, requester);
};

const deleteAccount = async (accountId, requester, currentPassword) => {
    assertAccountAccess(requester, accountId);
    const credentials = await developerModel.findDeveloperCredentialsById(accountId);
    if (!credentials) throw accountNotFoundError();

    if (!isPrivilegedRole(requester?.role)) {
        if (!currentPassword) {
            const error = new Error('Current password is required to delete your account');
            error.code = 'CURRENT_PASSWORD_REQUIRED';
            error.statusCode = 400;
            throw error;
        }

        const isPasswordValid = await verifyPassword(currentPassword, credentials.password_hash);
        if (!isPasswordValid) {
            const error = new Error('Current password is invalid');
            error.code = 'INVALID_CURRENT_PASSWORD';
            error.statusCode = 401;
            throw error;
        }
    }

    const deleted = await developerModel.softDeleteDeveloperAccount(accountId);
    if (!deleted) throw accountNotFoundError();

    return {
        id: accountId,
        deleted: true,
        deletionType: 'SOFT_DELETE',
    };
};

const updateAvatar = async (accountId, requester, file) => {
    assertAccountAccess(requester, accountId);
    const account = await developerModel.findDeveloperById(accountId);
    if (!account) throw accountNotFoundError();

    if (!file) {
        const error = new Error('Avatar file is required in the avatar form field');
        error.code = 'AVATAR_FILE_REQUIRED';
        error.statusCode = 400;
        throw error;
    }

    const storedAvatar = await uploadAvatar({
        buffer: file.buffer,
        publicId: `developer-${accountId}-${crypto.randomUUID()}`,
    });
    try {
        await developerModel.updateDeveloperAccount(accountId, {
            avatarUrl: storedAvatar.secure_url,
            avatarPublicId: storedAvatar.public_id,
        });
    } catch (error) {
        await deleteCloudinaryAvatar(storedAvatar.public_id).catch(() => {});
        throw error;
    }

    await deleteCloudinaryAvatar(account.avatar_public_id).catch(() => {});
    return getAccount(accountId, requester);
};

const deleteAvatar = async (accountId, requester) => {
    assertAccountAccess(requester, accountId);
    const account = await developerModel.findDeveloperById(accountId);
    if (!account) throw accountNotFoundError();

    await deleteCloudinaryAvatar(account.avatar_public_id);
    await developerModel.updateDeveloperAccount(accountId, {
        avatarUrl: null,
        avatarPublicId: null,
    });
    return getAccount(accountId, requester);
};

const verifyEmail = async (token) => {
    if (!token || typeof token !== 'string') {
        const error = new Error('Verification token is required');
        error.code = 'VERIFICATION_TOKEN_REQUIRED';
        throw error;
    }

    const user = await developerModel.findUserByVerificationToken(token);
    if (!user) {
        const error = new Error('Invalid verification token');
        error.code = 'INVALID_VERIFICATION_TOKEN';
        throw error;
    }

    if (user.is_verified) {
        return { message: 'Email is already verified', id: user.id, email: user.email, is_verified: 1 };
    }

    if (user.verification_expires && new Date(user.verification_expires) < new Date()) {
        const error = new Error('Verification token has expired');
        error.code = 'EXPIRED_VERIFICATION_TOKEN';
        throw error;
    }

    await developerModel.verifyUserEmail(user.id);

    return {
        id: user.id,
        email: user.email,
        is_verified: 1,
    };
};

const resendVerificationEmail = async (email) => {
    if (!email || typeof email !== 'string') {
        throw new Error('Email is required');
    }

    const user = await developerModel.findUserByEmail(email.trim().toLowerCase());
    if (!user) {
        throw new Error('User with this email does not exist');
    }

    if (user.is_verified) {
        throw new Error('Email is already verified');
    }

    const verificationToken = crypto.randomBytes(32).toString('hex');
    const verificationExpires = new Date(Date.now() + 24 * 60 * 60 * 1000);

    await developerModel.updateVerificationToken(user.id, verificationToken, verificationExpires);

    const userName = user.full_name || 'Developer';
    await sendVerificationEmail(user.email, verificationToken, userName);

    return {
        message: 'Verification link resent successfully',
    };
};

const logout = async (userId) => {
    const revoked = await developerModel.revokeUserTokens(userId);
    if (!revoked) {
        throw new Error('User not found');
    }
};

const createApiKey = async (userId) => {
    const apiKey = `sk_omni_${crypto.randomBytes(32).toString('hex')}`;
    const apiKeyHash = crypto
        .createHash('sha256')
        .update(apiKey)
        .digest('hex');

    const updated = await developerModel.updateApiKeyHash(userId, apiKeyHash);

    if (!updated) {
        const error = new Error('Developer account not found');
        error.code = 'DEVELOPER_NOT_FOUND';
        throw error;
    }

    return {
        apiKey,
    };
};

const jwt = require('jsonwebtoken');
const { getJwtConfig } = require('../../configs/jwt');

const createSession = async (user) => {
    const { secret, algorithm, issuer, audience, expiresIn } = getJwtConfig();
    const token = jwt.sign(
        {
            sub: String(user.id),
            role: user.role,
            token_version: Number(user.token_version),
        },
        secret,
        {
            algorithm,
            expiresIn,
            issuer,
            audience,
        },
    );

    return {
        token,
        user: {
            id: user.id,
            email: user.email,
            full_name: user.full_name,
            phone_number: user.phone_number,
            gender: user.gender,
            avatar_url: user.avatar_url,
            role: user.role,
            is_verified: user.is_verified,
            created_at: user.created_at,
            updated_at: user.updated_at,
        },
    };
};

const login = async (email, password, requestMeta = {}) => {
    const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    const user = normalizedEmail ? await developerModel.findUserByEmail(normalizedEmail) : null;
    let isPasswordValid = false;

    if (user && user.password_hash && typeof password === 'string') {
        isPasswordValid = await verifyPassword(password, user.password_hash);
    }

    if (!isPasswordValid || !user || user.role !== 'DEVELOPER') {
        await recordLoginEvent({
            userId: user?.id || null,
            email: normalizedEmail || null,
            authMethod: 'PASSWORD',
            status: 'FAILED',
            ipAddress: requestMeta.ipAddress,
            userAgent: requestMeta.userAgent,
        });
        const error = new Error('Invalid email or password');
        error.code = 'INVALID_CREDENTIALS';
        throw error;
    }

    if (Number(user.is_active) !== 1) {
        await recordLoginEvent({
            userId: user.id,
            email: user.email,
            authMethod: 'PASSWORD',
            status: 'FAILED',
            ipAddress: requestMeta.ipAddress,
            userAgent: requestMeta.userAgent,
        });
        const error = new Error('Your account is inactive');
        error.code = 'ACCOUNT_INACTIVE';
        throw error;
    }

    await recordLoginEvent({
        userId: user.id,
        email: user.email,
        authMethod: 'PASSWORD',
        status: 'SUCCESS',
        ipAddress: requestMeta.ipAddress,
        userAgent: requestMeta.userAgent,
    });

    return createSession(user);
};

module.exports = {
    createAccount,
    register,
    listAccounts,
    getAccount,
    updateAccount,
    deleteAccount,
    updateAvatar,
    deleteAvatar,
    login,
    createSession,
    verifyEmail,
    resendVerificationEmail,
    logout,
    createApiKey,
};

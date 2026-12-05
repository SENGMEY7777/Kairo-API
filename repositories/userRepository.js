'use strict';

const BaseRepository = require('./baseRepository');

class UserRepository extends BaseRepository {
  constructor(unitOfWork = null) {
    super(unitOfWork);
  }

  async findById(id) {
    const [rows] = await this.query(
      `SELECT id, full_name, email, phone_number, gender, avatar_url, avatar_public_id, role,
              is_active, is_verified, created_at, updated_at, deleted_at
       FROM users
       WHERE id = ?
       LIMIT 1`,
      [id]
    );
    return rows[0] || null;
  }

  async findByEmail(email) {
    const [rows] = await this.query(
      `SELECT id, email, password_hash, full_name, phone_number, gender, avatar_url, role,
              token_version, is_active, is_verified, created_at, updated_at
       FROM users
       WHERE email = ?
         AND deleted_at IS NULL
       LIMIT 1`,
      [email]
    );
    return rows[0] || null;
  }

  async findDeveloperById(id) {
    const [rows] = await this.query(
      `SELECT id, full_name, email, phone_number, gender, avatar_url, avatar_public_id, role,
              is_active, is_verified, created_at, updated_at
       FROM users
       WHERE id = ?
         AND role = 'DEVELOPER'
         AND is_active = 1
         AND deleted_at IS NULL
       LIMIT 1`,
      [id]
    );
    return rows[0] || null;
  }

  async findDeveloperCredentialsById(id) {
    const [rows] = await this.query(
      `SELECT id, email, password_hash, role, is_active, deleted_at
       FROM users
       WHERE id = ?
         AND role = 'DEVELOPER'
         AND is_active = 1
         AND deleted_at IS NULL
       LIMIT 1`,
      [id]
    );
    return rows[0] || null;
  }

  async listDevelopers() {
    const [rows] = await this.query(
      `SELECT id, full_name, email, phone_number, gender, avatar_url, role,
              is_active, is_verified, created_at, updated_at
       FROM users
       WHERE role = 'DEVELOPER'
         AND is_active = 1
         AND deleted_at IS NULL
       ORDER BY created_at DESC`
    );
    return rows;
  }

  async updateDeveloperAccount(id, updates = {}) {
    const updateFields = [];
    const values = [];
    const hasOwn = (key) => Object.prototype.hasOwnProperty.call(updates, key);

    if (hasOwn('fullName')) {
      updateFields.push('full_name = ?');
      values.push(updates.fullName);
    }
    if (hasOwn('email')) {
      updateFields.push(
        'email = ?',
        'is_verified = 0',
        'verification_token = ?',
        'verification_expires = ?',
      );
      values.push(updates.email, updates.verificationToken, updates.verificationExpires);
    }
    if (hasOwn('phoneNumber')) {
      updateFields.push('phone_number = ?');
      values.push(updates.phoneNumber);
    }
    if (hasOwn('gender')) {
      updateFields.push('gender = ?');
      values.push(updates.gender);
    }
    if (hasOwn('avatarUrl')) {
      updateFields.push('avatar_url = ?');
      values.push(updates.avatarUrl);
    }
    if (hasOwn('avatarPublicId')) {
      updateFields.push('avatar_public_id = ?');
      values.push(updates.avatarPublicId);
    }
    if (hasOwn('passwordHash')) {
      updateFields.push('password_hash = ?', 'token_version = token_version + 1');
      values.push(updates.passwordHash);
    }

    if (!updateFields.length) return false;

    values.push(id);
    const [result] = await this.query(
      `UPDATE users
       SET ${updateFields.join(', ')}
       WHERE id = ?
         AND role = 'DEVELOPER'
         AND is_active = 1
         AND deleted_at IS NULL`,
      values
    );
    return result.affectedRows > 0;
  }

  async softDeleteDeveloperAccount(id) {
    const [result] = await this.query(
      `UPDATE users
       SET is_active = 0,
           deleted_at = CURRENT_TIMESTAMP,
           token_version = token_version + 1,
           api_key_hash = NULL,
           verification_token = NULL,
           verification_expires = NULL
       WHERE id = ?
         AND role = 'DEVELOPER'
         AND is_active = 1
         AND deleted_at IS NULL`,
      [id]
    );
    return result.affectedRows > 0;
  }

  async findByVerificationToken(token) {
    const [rows] = await this.query(
      `SELECT id, email, is_verified, verification_expires
       FROM users
       WHERE verification_token = ?
         AND deleted_at IS NULL
       LIMIT 1`,
      [token]
    );
    return rows[0] || null;
  }

  async create(userData) {
    const {
      id,
      email,
      passwordHash,
      fullName,
      phoneNumber = null,
      gender = null,
      avatarUrl = null,
      role = 'DEVELOPER',
      verificationToken = null,
      verificationExpires = null,
    } = userData;

    const [result] = await this.query(
      `INSERT INTO users (
        id, email, password_hash, full_name, phone_number, gender,
        avatar_url, role, is_active, is_verified, verification_token, verification_expires
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 0, ?, ?)`,
      [
        id,
        email,
        passwordHash,
        fullName,
        phoneNumber,
        gender,
        avatarUrl,
        role,
        verificationToken,
        verificationExpires,
      ]
    );

    return result;
  }

  async createOAuthDeveloper({ id, email, passwordHash, fullName, avatarUrl = null }) {
    await this.query(
      `INSERT INTO users (
        id, email, password_hash, full_name, avatar_url, role,
        is_active, is_verified, verification_token, verification_expires
      ) VALUES (?, ?, ?, ?, ?, 'DEVELOPER', 1, 1, NULL, NULL)`,
      [id, email, passwordHash, fullName, avatarUrl],
    );
  }

  async markOAuthVerified(id) {
    await this.query(
      `UPDATE users
       SET is_verified = 1,
           verification_token = NULL,
           verification_expires = NULL
       WHERE id = ?
         AND role = 'DEVELOPER'
         AND is_active = 1
         AND deleted_at IS NULL`,
      [id],
    );
  }

  async updateOAuthAvatar(id, avatarUrl) {
    if (!avatarUrl) return false;

    const [result] = await this.query(
      `UPDATE users
       SET avatar_url = COALESCE(NULLIF(avatar_url, ''), ?)
       WHERE id = ?
         AND role = 'DEVELOPER'
         AND is_active = 1
         AND deleted_at IS NULL`,
      [avatarUrl, id],
    );
    return result.affectedRows > 0;
  }

  async verifyEmail(userId) {
    const [result] = await this.query(
      `UPDATE users
       SET is_verified = 1,
           verification_token = NULL,
           verification_expires = NULL
       WHERE id = ?`,
      [userId]
    );
    return result.affectedRows > 0;
  }

  async markGoogleVerified(id) {
    return this.markOAuthVerified(id);
  }

  async updateVerificationToken(userId, token, expires) {
    const [result] = await this.query(
      `UPDATE users
       SET verification_token = ?,
           verification_expires = ?
       WHERE id = ?
         AND deleted_at IS NULL`,
      [token, expires, userId]
    );
    return result.affectedRows > 0;
  }

  async revokeTokens(userId) {
    const [result] = await this.query(
      `UPDATE users
       SET token_version = token_version + 1
       WHERE id = ?
         AND is_active = 1
         AND deleted_at IS NULL`,
      [userId]
    );
    return result.affectedRows > 0;
  }

  async updateApiKeyHash(userId, apiKeyHash) {
    const [result] = await this.query(
      `UPDATE users
       SET api_key_hash = ?
       WHERE id = ?
         AND role = 'DEVELOPER'
         AND is_active = 1
         AND deleted_at IS NULL`,
      [apiKeyHash, userId]
    );
    return result.affectedRows > 0;
  }
}

module.exports = UserRepository;

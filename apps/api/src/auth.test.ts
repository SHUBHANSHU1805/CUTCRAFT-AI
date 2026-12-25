import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { signToken, verifyToken } from './middleware/auth.js';

describe('api auth token helpers', () => {
  it('signs and verifies JWT payloads accurately', () => {
    const token = signToken({
      userId: '507f1f77bcf86cd799439011',
      email: 'editor@cutcraft.ai',
      role: 'user',
    });
    const decoded = verifyToken(token);
    assert.equal(decoded.userId, '507f1f77bcf86cd799439011');
    assert.equal(decoded.email, 'editor@cutcraft.ai');
    assert.equal(decoded.role, 'user');
  });

  it('rejects tampered tokens', () => {
    assert.throws(() => verifyToken('invalid.jwt.token'));
  });
});

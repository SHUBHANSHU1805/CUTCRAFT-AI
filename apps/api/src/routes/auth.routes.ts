import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { LoginSchema, RegisterSchema, type UserDTO } from '@cutcraft/shared';
import { UserModel } from '../models/index.js';
import { AppError } from '../lib/errors.js';
import { requireAuth, signToken } from '../middleware/auth.js';

export const authRouter = Router();

function toUserDTO(user: {
  _id: { toString(): string };
  name: string;
  email: string;
  role: 'user' | 'admin';
  createdAt: Date;
}): UserDTO {
  return {
    id: user._id.toString(),
    name: user.name,
    email: user.email,
    role: user.role,
    createdAt: user.createdAt.toISOString(),
  };
}

authRouter.post('/register', async (req, res, next) => {
  try {
    const input = RegisterSchema.parse(req.body);
    const existing = await UserModel.findOne({ email: input.email }).lean();
    if (existing) {
      throw new AppError(409, 'EMAIL_EXISTS', 'An account with this email already exists');
    }
    const passwordHash = await bcrypt.hash(input.password, 12);
    const user = await UserModel.create({
      name: input.name,
      email: input.email,
      passwordHash,
      role: 'user',
    });
    const token = signToken({ userId: user._id.toString(), email: user.email, role: user.role });
    res.status(201).json({
      success: true,
      data: {
        token,
        user: toUserDTO(user),
      },
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/login', async (req, res, next) => {
  try {
    const input = LoginSchema.parse(req.body);
    const user = await UserModel.findOne({ email: input.email }).select('+passwordHash');
    if (!user) {
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
    }
    const valid = await bcrypt.compare(input.password, user.passwordHash);
    if (!valid) {
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
    }
    const token = signToken({ userId: user._id.toString(), email: user.email, role: user.role });
    res.json({
      success: true,
      data: {
        token,
        user: toUserDTO(user),
      },
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/logout', (_req, res) => {
  res.json({ success: true, data: { loggedOut: true } });
});

authRouter.get('/me', requireAuth, async (req, res, next) => {
  try {
    const user = await UserModel.findById(req.auth!.userId);
    if (!user) {
      throw new AppError(404, 'USER_NOT_FOUND', 'User not found');
    }
    res.json({ success: true, data: toUserDTO(user) });
  } catch (err) {
    next(err);
  }
});

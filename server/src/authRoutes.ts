import { Router, type Request, type Response, type NextFunction } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import rateLimit from 'express-rate-limit';
import { dbConfigured, query } from './db.js';

const COOKIE = 'lp_token';
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

export function authConfigured(): boolean {
  return dbConfigured() && Boolean(process.env.JWT_SECRET);
}

function fail(res: Response, status: number, error: string): Response {
  return res.status(status).json({ error });
}

function cookieOpts(req: Request) {
  const secure = req.secure || req.get('x-forwarded-proto') === 'https';
  return { httpOnly: true, sameSite: 'lax' as const, secure, path: '/', maxAge: MAX_AGE_MS };
}

function signToken(userId: string, email: string): string {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error('JWT_SECRET is not set.');
  return jwt.sign({ sub: userId, email }, secret, { expiresIn: '30d' });
}

export interface AuthedRequest extends Request {
  auth?: { userId: string; email: string };
}

export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (!authConfigured()) {
    fail(res, 503, 'Sign-in is not configured on this server yet.');
    return;
  }
  const token = req.cookies?.[COOKIE];
  if (!token) {
    fail(res, 401, 'Sign in to continue.');
    return;
  }
  try {
    const payload = jwt.verify(String(token), process.env.JWT_SECRET!) as jwt.JwtPayload;
    const userId = typeof payload.sub === 'string' ? payload.sub : '';
    const email = typeof payload.email === 'string' ? payload.email : '';
    if (!userId || !email) throw new Error('bad payload');
    req.auth = { userId, email };
    next();
  } catch {
    fail(res, 401, 'Your session expired. Sign in again.');
  }
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const authLimiter = rateLimit({
  windowMs: 15 * 60_000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many attempts — please wait a few minutes and try again.' },
});

export const authRouter = Router();

authRouter.post('/signup', authLimiter, async (req, res) => {
  if (!authConfigured()) return void fail(res, 503, 'Sign-in is not configured on this server yet.');
  const email = String(req.body?.email ?? '').trim().toLowerCase().slice(0, 254);
  const password = String(req.body?.password ?? '');
  if (!EMAIL_RE.test(email)) return void fail(res, 400, 'Enter a valid email address.');
  if (password.length < 8) return void fail(res, 400, 'Password must be at least 8 characters.');
  if (password.length > 200) return void fail(res, 400, 'Password is too long.');

  try {
    const hash = await bcrypt.hash(password, 10);
    const r = await query<{ id: string }>(
      'INSERT INTO users (email, password_hash) VALUES ($1, $2) RETURNING id',
      [email, hash],
    );
    const userId = r.rows[0].id;
    res.cookie(COOKIE, signToken(userId, email), cookieOpts(req));
    res.status(201).json({ email });
  } catch (e) {
    if ((e as { code?: string }).code === '23505') {
      return void fail(res, 409, 'An account with this email already exists. Try signing in.');
    }
    console.error('[auth] signup failed:', (e as Error).message);
    fail(res, 500, 'Could not create account. Try again shortly.');
  }
});

authRouter.post('/login', authLimiter, async (req, res) => {
  if (!authConfigured()) return void fail(res, 503, 'Sign-in is not configured on this server yet.');
  const email = String(req.body?.email ?? '').trim().toLowerCase();
  const password = String(req.body?.password ?? '');
  if (!email || !password) return void fail(res, 400, 'Enter your email and password.');

  try {
    const r = await query<{ id: string; email: string; password_hash: string }>(
      'SELECT id, email, password_hash FROM users WHERE email = $1',
      [email],
    );
    const user = r.rows[0];
    const ok = user ? await bcrypt.compare(password, user.password_hash) : false;
    if (!ok) return void fail(res, 401, 'Invalid email or password.');
    res.cookie(COOKIE, signToken(user.id, user.email), cookieOpts(req));
    res.json({ email: user.email });
  } catch (e) {
    console.error('[auth] login failed:', (e as Error).message);
    fail(res, 500, 'Could not sign in. Try again shortly.');
  }
});

authRouter.post('/logout', (_req, res) => {
  res.clearCookie(COOKIE, { path: '/' });
  res.json({ ok: true });
});

authRouter.get('/me', requireAuth, (req: AuthedRequest, res) => {
  res.json({ email: req.auth!.email });
});

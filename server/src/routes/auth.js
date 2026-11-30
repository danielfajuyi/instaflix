import express from 'express';
import {
  register,
  login,
  getMe,
  googleAuthRedirect,
  googleCallback,
} from '../controllers/authController.js';
import { authenticateUser } from '../middleware/auth.js';

const router = express.Router();

// ── Email / password auth ───────────────────────────────────────────────────
router.post('/register', register);
router.post('/login', login);
router.get('/me', authenticateUser, getMe);

// ── Google OAuth (fully backend-controlled via Google Cloud Console) ─────────
// Step 1: redirect user to Google's consent screen
router.get('/google', googleAuthRedirect);

// Step 2: Google redirects back here with an auth code
router.get('/google/callback', googleCallback);

export default router;

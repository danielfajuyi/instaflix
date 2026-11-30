import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { OAuth2Client } from 'google-auth-library';
import supabase from '../db/supabase.js';

// ─── Helpers ────────────────────────────────────────────────────────────────

const generateToken = (userId) =>
  jwt.sign({ id: userId }, process.env.JWT_SECRET, { expiresIn: '30d' });

const googleClient = new OAuth2Client(
  process.env.GOOGLE_CLIENT_ID,
  process.env.GOOGLE_CLIENT_SECRET
);

// Resolve the public base URL: on Vercel, prefer the request host if env still points to localhost
const getBaseUrl = (req, envUrl, fallback) => {
  if (envUrl && (!process.env.VERCEL || !envUrl.includes('localhost'))) {
    return envUrl.replace(/\/$/, '');
  }
  if (req?.get('host')) {
    return `${req.protocol}://${req.get('host')}`;
  }
  return fallback;
};

// ─── Register (email + password) ────────────────────────────────────────────

export const register = async (req, res) => {
  try {
    const { username, email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ message: 'Email and password are required' });
    }

    // Check if user already exists
    const { data: existing } = await supabase
      .from('users')
      .select('id, google_id')
      .eq('email', email.toLowerCase())
      .maybeSingle();

    if (existing) {
      if (existing.google_id) {
        return res.status(400).json({
          message: 'An account with this email already exists via Google Sign-In. Please sign in with Google.',
        });
      }
      return res.status(400).json({ message: 'Email is already registered' });
    }

    // Hash password
    const hashedPassword = await bcrypt.hash(password, 12);

    // Create user in Supabase
    const { data: user, error } = await supabase
      .from('users')
      .insert({
        username: username || email.split('@')[0],
        email: email.toLowerCase(),
        password: hashedPassword,
      })
      .select('id, username, email, avatar')
      .single();

    if (error) {
      console.error('Register DB error:', error);
      return res.status(500).json({ message: 'Failed to create account' });
    }

    res.status(201).json({
      id: user.id,
      username: user.username,
      email: user.email,
      avatar: user.avatar,
      token: generateToken(user.id),
    });
  } catch (err) {
    console.error('Register error:', err);
    res.status(500).json({ message: 'Server error during registration' });
  }
};

// ─── Login (email + password) ────────────────────────────────────────────────

export const login = async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ message: 'Email and password are required' });
    }

    // Fetch user WITH password
    const { data: user, error } = await supabase
      .from('users')
      .select('id, username, email, avatar, password, google_id')
      .eq('email', email.toLowerCase())
      .maybeSingle();

    if (error) {
      console.error('Login DB error:', error);
      return res.status(500).json({ message: 'Server error during login' });
    }

    if (!user) {
      return res.status(401).json({ message: 'Invalid email or password' });
    }

    // Google-only account trying to use password login
    if (user.google_id && !user.password) {
      return res.status(401).json({
        message: 'This account uses Google Sign-In. Please sign in with Google.',
      });
    }

    const passwordMatch = await bcrypt.compare(password, user.password || '');
    if (!passwordMatch) {
      return res.status(401).json({ message: 'Invalid email or password' });
    }

    res.json({
      id: user.id,
      username: user.username,
      email: user.email,
      avatar: user.avatar,
      token: generateToken(user.id),
    });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ message: 'Server error during login' });
  }
};

// ─── Get current user ────────────────────────────────────────────────────────

export const getMe = async (req, res) => {
  try {
    const { data: user, error } = await supabase
      .from('users')
      .select('id, username, email, avatar, created_at')
      .eq('id', req.user.id)
      .maybeSingle();

    if (error || !user) {
      return res.status(404).json({ message: 'User not found' });
    }

    res.json({
      id: user.id,
      username: user.username,
      email: user.email,
      avatar: user.avatar,
      createdAt: user.created_at,
    });
  } catch (err) {
    console.error('getMe error:', err);
    res.status(500).json({ message: 'Server error' });
  }
};

// ─── Google OAuth: Step 1 – redirect to Google ───────────────────────────────
// The URL is built server-side using credentials from Google Cloud Console.

export const googleAuthRedirect = (req, res) => {
  const baseUrl = getBaseUrl(req, process.env.SERVER_URL, 'http://localhost:5000');
  const redirectUri = `${baseUrl}/api/auth/google/callback`;

  const url = googleClient.generateAuthUrl({
    access_type: 'offline',
    scope: ['openid', 'email', 'profile'],
    redirect_uri: redirectUri,
    prompt: 'select_account',
  });

  res.redirect(url);
};

// ─── Google OAuth: Step 2 – handle callback from Google ─────────────────────

export const googleCallback = async (req, res) => {
  const clientUrl = getBaseUrl(req, process.env.CLIENT_URL, 'http://localhost:3000');
  const serverUrl = getBaseUrl(req, process.env.SERVER_URL, 'http://localhost:5000');

  try {
    const { code, error: oauthError } = req.query;

    if (oauthError) {
      console.error('Google OAuth error from Google:', oauthError);
      return res.redirect(`${clientUrl}?auth_error=${encodeURIComponent(oauthError)}`);
    }

    if (!code) {
      return res.redirect(`${clientUrl}?auth_error=no_code`);
    }

    const redirectUri = `${serverUrl}/api/auth/google/callback`;

    // Exchange code for tokens
    const { tokens } = await googleClient.getToken({ code, redirect_uri: redirectUri });
    googleClient.setCredentials(tokens);

    // Verify ID token
    const ticket = await googleClient.verifyIdToken({
      idToken: tokens.id_token,
      audience: process.env.GOOGLE_CLIENT_ID,
    });

    const payload = ticket.getPayload();
    const { sub: googleId, email, name, picture } = payload;

    if (!email) {
      return res.redirect(`${clientUrl}?auth_error=no_email`);
    }

    // ── Upsert user in Supabase ──────────────────────────────────────────────
    // 1. Try to find by Google ID first
    let { data: user } = await supabase
      .from('users')
      .select('id, username, email, avatar')
      .eq('google_id', googleId)
      .maybeSingle();

    if (!user) {
      // 2. Try to find by email (account linking)
      const { data: emailUser } = await supabase
        .from('users')
        .select('id, username, email, avatar, google_id')
        .eq('email', email.toLowerCase())
        .maybeSingle();

      if (emailUser) {
        // Link Google to existing email account
        const { data: linked, error: linkErr } = await supabase
          .from('users')
          .update({
            google_id: googleId,
            avatar: emailUser.avatar || picture,
          })
          .eq('id', emailUser.id)
          .select('id, username, email, avatar')
          .single();

        if (linkErr) {
          console.error('Account linking error:', linkErr);
          return res.redirect(`${clientUrl}?auth_error=link_failed`);
        }
        user = linked;
      } else {
        // 3. Create brand-new user
        const username =
          (name || email.split('@')[0])
            .replace(/\s+/g, '')
            .toLowerCase()
            .slice(0, 20) + Math.random().toString(36).slice(-4);

        const { data: newUser, error: createErr } = await supabase
          .from('users')
          .insert({
            google_id: googleId,
            email: email.toLowerCase(),
            username,
            avatar: picture || '',
          })
          .select('id, username, email, avatar')
          .single();

        if (createErr) {
          console.error('User creation error:', createErr);
          return res.redirect(`${clientUrl}?auth_error=create_failed`);
        }
        user = newUser;
      }
    }

    // Issue a JWT and redirect to the client
    const token = generateToken(user.id);
    res.redirect(`${clientUrl}?token=${token}`);
  } catch (err) {
    console.error('Google callback error:', err);
    res.redirect(`${clientUrl}?auth_error=${encodeURIComponent(err.message || 'google_auth_failed')}`);
  }
};

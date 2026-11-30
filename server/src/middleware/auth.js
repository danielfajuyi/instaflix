import dotenv from 'dotenv';
dotenv.config();

import jwt from 'jsonwebtoken';
import supabase from '../db/supabase.js';

// Verifies the JWT and attaches req.user = { id }
export const authenticateUser = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;

    if (!authHeader?.startsWith('Bearer ')) {
      return res.status(401).json({ success: false, message: 'No token provided' });
    }

    const token = authHeader.slice(7);

    let decoded;
    try {
      decoded = jwt.verify(token, process.env.JWT_SECRET);
    } catch (err) {
      return res.status(401).json({ success: false, message: 'Invalid or expired token' });
    }

    // Optionally verify the user still exists in Supabase
    const { data: user } = await supabase
      .from('users')
      .select('id')
      .eq('id', decoded.id)
      .maybeSingle();

    if (!user) {
      return res.status(401).json({ success: false, message: 'User no longer exists' });
    }

    req.user = { id: decoded.id };
    next();
  } catch (err) {
    console.error('Auth middleware error:', err);
    return res.status(401).json({ success: false, message: 'Authentication failed' });
  }
};

// Optional auth — doesn't block unauthenticated requests
export const optionalAuth = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;
    if (authHeader?.startsWith('Bearer ')) {
      const token = authHeader.slice(7);
      try {
        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        req.user = { id: decoded.id };
      } catch {
        // Invalid token is fine for optional routes
      }
    }
    next();
  } catch {
    next();
  }
};

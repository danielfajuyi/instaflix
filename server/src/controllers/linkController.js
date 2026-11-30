import { validationResult } from 'express-validator';
import axios from 'axios';
import supabase from '../db/supabase.js';

// ─── Helpers ─────────────────────────────────────────────────────────────────

function requireAuth(req, res) {
  if (!req.user?.id) {
    res.status(401).json({ success: false, message: 'Authentication required' });
    return false;
  }
  return true;
}

function normalizeInstagramUrl(url) {
  // Strip query parameters and ensure trailing slash
  let normalized = url.replace(/\?.*$/, '');
  if (!normalized.endsWith('/')) normalized += '/';
  return normalized;
}

// ─── GET /api/links ───────────────────────────────────────────────────────────

export const getLinks = async (req, res) => {
  if (!requireAuth(req, res)) return;

  try {
    const { tag, q, sort = 'newest' } = req.query;

    let query = supabase
      .from('links')
      .select('*')
      .eq('user_id', req.user.id)
      .limit(100);

    if (tag) query = query.ilike('tag', tag);
    if (q) query = query.ilike('caption', `%${q}%`);

    query = query.order('created_at', { ascending: sort === 'oldest' });

    const { data, error } = await query;
    if (error) throw error;

    res.json(data);
  } catch (err) {
    console.error('getLinks error:', err);
    res.status(500).json({ success: false, message: 'Failed to fetch links' });
  }
};

// ─── GET /api/links/grouped ───────────────────────────────────────────────────

export const getGroupedLinks = async (req, res) => {
  if (!requireAuth(req, res)) return;

  try {
    const { data, error } = await supabase
      .from('links')
      .select('*')
      .eq('user_id', req.user.id)
      .order('created_at', { ascending: false });

    if (error) throw error;

    // Group by tag
    const grouped = (data || []).reduce((acc, link) => {
      const key = link.tag;
      if (!acc[key]) acc[key] = [];
      acc[key].push(link);
      return acc;
    }, {});

    res.json(grouped);
  } catch (err) {
    console.error('getGroupedLinks error:', err);
    res.status(500).json({ success: false, message: 'Failed to fetch grouped links' });
  }
};

// ─── GET /api/links/tags ──────────────────────────────────────────────────────

export const getTags = async (req, res) => {
  if (!requireAuth(req, res)) return;

  try {
    const { data, error } = await supabase
      .from('links')
      .select('tag')
      .eq('user_id', req.user.id);

    if (error) throw error;

    const tags = [...new Set((data || []).map((r) => r.tag))].sort();
    res.json(tags);
  } catch (err) {
    console.error('getTags error:', err);
    res.status(500).json({ success: false, message: 'Failed to fetch tags' });
  }
};

// ─── GET /api/links/:id ───────────────────────────────────────────────────────

export const getLinkById = async (req, res) => {
  if (!requireAuth(req, res)) return;

  try {
    const { data, error } = await supabase
      .from('links')
      .select('*')
      .eq('id', req.params.id)
      .eq('user_id', req.user.id)
      .maybeSingle();

    if (error) throw error;
    if (!data) return res.status(404).json({ success: false, message: 'Link not found' });

    res.json(data);
  } catch (err) {
    console.error('getLinkById error:', err);
    res.status(500).json({ success: false, message: 'Failed to fetch link' });
  }
};

// ─── POST /api/links ──────────────────────────────────────────────────────────

export const createLink = async (req, res) => {
  if (!requireAuth(req, res)) return;

  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ success: false, message: 'Validation failed', errors: errors.array() });
  }

  try {
    const { url, caption, tag } = req.body;
    const normalizedUrl = normalizeInstagramUrl(url.trim());

    // Check for duplicate URL within this user's links
    const { data: existing } = await supabase
      .from('links')
      .select('id')
      .eq('url', normalizedUrl)
      .eq('user_id', req.user.id)
      .maybeSingle();

    if (existing) {
      return res.status(409).json({ success: false, message: 'This Instagram URL has already been saved' });
    }

    // Optionally fetch oEmbed metadata
    let embedHtml = null;
    let metadata = {};
    try {
      const embedData = await fetchInstagramEmbed(normalizedUrl);
      if (embedData) {
        embedHtml = embedData.html || null;
        metadata = {
          title: embedData.title || null,
          description: embedData.author_name || null,
          thumbnail: embedData.thumbnail_url || null,
        };
      }
    } catch (embedErr) {
      console.warn('oEmbed fetch failed (continuing):', embedErr.message);
    }

    const { data: link, error } = await supabase
      .from('links')
      .insert({
        user_id: req.user.id,
        url: normalizedUrl,
        caption: caption?.trim() || '',
        tag: tag.trim(),
        embed_html: embedHtml,
        metadata,
      })
      .select('*')
      .single();

    if (error) throw error;

    res.status(201).json(link);
  } catch (err) {
    console.error('createLink error:', err);
    res.status(500).json({ success: false, message: 'Failed to create link' });
  }
};

// ─── PATCH /api/links/:id ─────────────────────────────────────────────────────

export const updateLink = async (req, res) => {
  if (!requireAuth(req, res)) return;

  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ success: false, message: 'Validation failed', errors: errors.array() });
  }

  try {
    const { caption, tag } = req.body;
    const updates = {};
    if (caption !== undefined) updates.caption = caption.trim();
    if (tag !== undefined) updates.tag = tag.trim();

    const { data, error } = await supabase
      .from('links')
      .update(updates)
      .eq('id', req.params.id)
      .eq('user_id', req.user.id)
      .select('*')
      .maybeSingle();

    if (error) throw error;
    if (!data) return res.status(404).json({ success: false, message: 'Link not found' });

    res.json(data);
  } catch (err) {
    console.error('updateLink error:', err);
    res.status(500).json({ success: false, message: 'Failed to update link' });
  }
};

// ─── DELETE /api/links/:id ────────────────────────────────────────────────────

export const deleteLink = async (req, res) => {
  if (!requireAuth(req, res)) return;

  try {
    const { data, error } = await supabase
      .from('links')
      .delete()
      .eq('id', req.params.id)
      .eq('user_id', req.user.id)
      .select('id')
      .maybeSingle();

    if (error) throw error;
    if (!data) return res.status(404).json({ success: false, message: 'Link not found' });

    res.json({ success: true, message: 'Link deleted successfully' });
  } catch (err) {
    console.error('deleteLink error:', err);
    res.status(500).json({ success: false, message: 'Failed to delete link' });
  }
};

// ─── Instagram oEmbed helper ──────────────────────────────────────────────────

async function fetchInstagramEmbed(url) {
  // Try Facebook Graph API oEmbed (requires access token)
  if (process.env.INSTAGRAM_ACCESS_TOKEN) {
    try {
      const { data } = await axios.get(
        `https://graph.facebook.com/v18.0/instagram_oembed`,
        {
          params: { url, access_token: process.env.INSTAGRAM_ACCESS_TOKEN },
          timeout: 5000,
        }
      );
      return data;
    } catch (e) {
      console.warn('Graph API oEmbed failed:', e.message);
    }
  }

  // Public fallback
  try {
    const { data } = await axios.get(`https://www.instagram.com/p/oembed/`, {
      params: { url },
      timeout: 5000,
      headers: { 'User-Agent': 'Instaflix/1.0' },
    });
    return data;
  } catch (e) {
    console.warn('Public oEmbed failed:', e.message);
    return null;
  }
}

/**
 * One-time migration script: MongoDB -> Supabase
 *
 * Moves all existing users and links from MongoDB into Supabase PostgreSQL,
 * mapping MongoDB ObjectIds to new Supabase UUIDs and keeping passwords,
 * Google IDs, avatars, captions, tags, and timestamps intact.
 *
 * Safe to re-run (skips existing emails and duplicate user+url links).
 *
 * Usage:
 *   1. Ensure SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, and MONGODB_URI are set
 *      (in server/.env or passed inline in the terminal).
 *   2. Run from server/:
 *        node src/scripts/migrate-mongo-to-supabase.js
 */

import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import mongoose from 'mongoose';
import { createClient } from '@supabase/supabase-js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.join(__dirname, '../../.env') });

const MONGODB_URI = process.env.MONGODB_URI;
const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!MONGODB_URI) {
  console.error('❌ Missing MONGODB_URI. Pass it in server/.env or as an env var.');
  process.exit(1);
}
if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  console.error('❌ Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in server/.env.');
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

async function migrate() {
  console.log('🔌 Connecting to MongoDB...');
  await mongoose.connect(MONGODB_URI);
  console.log('✅ Connected to MongoDB');

  const db = mongoose.connection.db;
  const mongoUsers = await db.collection('users').find({}).toArray();
  const mongoLinks = await db.collection('links').find({}).toArray();

  console.log(`📦 Found ${mongoUsers.length} users and ${mongoLinks.length} links in MongoDB`);

  // Map old MongoDB userId (and optional legacy supabaseId) -> new Supabase UUID
  const userIdMap = new Map();
  let usersCreated = 0;
  let usersSkipped = 0;

  for (const u of mongoUsers) {
    const email = (u.email || '').trim().toLowerCase();
    if (!email) {
      console.warn(`⚠️  Skipping MongoDB user ${u._id} (no email)`);
      continue;
    }

    // Check if user already exists in Supabase
    const { data: existing, error: findErr } = await supabase
      .from('users')
      .select('id')
      .eq('email', email)
      .maybeSingle();

    if (findErr) {
      console.error(`❌ Error looking up ${email}:`, findErr.message);
      continue;
    }

    let supabaseUserId = existing?.id;

    if (!supabaseUserId) {
      let username = (u.username || email.split('@')[0]).trim();

      const insertPayload = {
        username,
        email,
        password: u.password || null, // bcrypt hash transfers directly
        google_id: u.googleId || null,
        avatar: u.avatar || '',
        role: u.role === 'admin' ? 'admin' : 'user',
        created_at: u.createdAt ? new Date(u.createdAt).toISOString() : new Date().toISOString(),
        updated_at: u.updatedAt ? new Date(u.updatedAt).toISOString() : new Date().toISOString(),
      };

      let { data: created, error: insertErr } = await supabase
        .from('users')
        .insert(insertPayload)
        .select('id')
        .single();

      // Handle duplicate username if another user already took it
      if (insertErr && insertErr.code === '23505' && insertErr.message?.includes('username')) {
        insertPayload.username = `${username}_${u._id.toString().slice(-4)}`;
        ({ data: created, error: insertErr } = await supabase
          .from('users')
          .insert(insertPayload)
          .select('id')
          .single());
      }

      if (insertErr) {
        console.error(`❌ Failed to insert user ${email}:`, insertErr.message);
        continue;
      }

      supabaseUserId = created.id;
      usersCreated++;
      console.log(`👤 Migrated user: ${email} -> ${supabaseUserId}`);
    } else {
      usersSkipped++;
    }

    userIdMap.set(u._id.toString(), supabaseUserId);
    if (u.supabaseId) {
      userIdMap.set(u.supabaseId.toString(), supabaseUserId);
    }
  }

  let linksCreated = 0;
  let linksSkipped = 0;
  let linksOrphaned = 0;

  for (const l of mongoLinks) {
    const newUserId = userIdMap.get(String(l.userId));
    if (!newUserId) {
      linksOrphaned++;
      console.warn(`⚠️  Skipping link ${l._id} (no matching user for userId=${l.userId})`);
      continue;
    }

    const { error: linkErr } = await supabase
      .from('links')
      .upsert(
        {
          user_id: newUserId,
          url: l.url,
          caption: (l.caption || '').slice(0, 1000),
          tag: (l.tag || 'General').trim().slice(0, 50),
          provider: l.provider || 'instagram',
          embed_html: l.embedHtml || null,
          metadata: l.metadata || {},
          created_at: l.createdAt ? new Date(l.createdAt).toISOString() : new Date().toISOString(),
          updated_at: l.updatedAt ? new Date(l.updatedAt).toISOString() : new Date().toISOString(),
        },
        { onConflict: 'user_id,url', ignoreDuplicates: true }
      );

    if (linkErr) {
      console.error(`❌ Failed to migrate link ${l.url}:`, linkErr.message);
      linksSkipped++;
    } else {
      linksCreated++;
    }
  }

  console.log('\n🎉 Migration finished!');
  console.log(`   Users: ${usersCreated} created, ${usersSkipped} already existed`);
  console.log(`   Links: ${linksCreated} migrated/upserted, ${linksSkipped} failed, ${linksOrphaned} orphaned`);

  await mongoose.disconnect();
  process.exit(0);
}

migrate().catch(async (err) => {
  console.error('❌ Migration failed:', err);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});

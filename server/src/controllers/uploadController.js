import cloudinary from '../config/cloudinary.js';
import supabase from '../db/supabase.js';

// ─── GET /api/upload/signature ────────────────────────────────────────────────
// The backend signs an upload request with its secret key.
// The frontend receives (signature, timestamp, api_key, cloud_name) and uses
// those to upload a file directly from the browser to Cloudinary — the file
// NEVER touches our server. This keeps bandwidth low and is the recommended
// pattern for serverless deployments (Vercel).

export const getUploadSignature = (req, res) => {
  try {
    const folder = `instaflix/avatars/${req.user.id}`;
    const timestamp = Math.round(Date.now() / 1000);

    // Only allow image uploads, max 2 MB, overwrite existing avatar
    const paramsToSign = {
      folder,
      timestamp,
      overwrite: true,
      resource_type: 'image',
      // Cloudinary transformation applied at upload time
      transformation: 'w_200,h_200,c_fill,g_face,q_auto,f_auto',
    };

    const signature = cloudinary.utils.api_sign_request(
      paramsToSign,
      process.env.CLOUDINARY_API_SECRET
    );

    res.json({
      signature,
      timestamp,
      apiKey: process.env.CLOUDINARY_API_KEY,
      cloudName: process.env.CLOUDINARY_CLOUD_NAME,
      folder,
    });
  } catch (err) {
    console.error('Signature generation error:', err);
    res.status(500).json({ success: false, message: 'Failed to generate upload signature' });
  }
};

// ─── POST /api/upload/avatar ──────────────────────────────────────────────────
// Called AFTER the frontend has uploaded the file to Cloudinary.
// The frontend sends back the secure_url returned by Cloudinary, and we
// persist it in Supabase as the user's avatar.

export const saveAvatar = async (req, res) => {
  try {
    const { avatarUrl, publicId } = req.body;

    if (!avatarUrl) {
      return res.status(400).json({ success: false, message: 'avatarUrl is required' });
    }

    // Verify the URL actually belongs to our Cloudinary account (security check)
    const expectedPrefix = `https://res.cloudinary.com/${process.env.CLOUDINARY_CLOUD_NAME}/`;
    if (!avatarUrl.startsWith(expectedPrefix)) {
      return res.status(400).json({ success: false, message: 'Invalid avatar URL' });
    }

    // Delete the previous avatar from Cloudinary if the user had one
    try {
      const { data: existing } = await supabase
        .from('users')
        .select('cloudinary_avatar_id')
        .eq('id', req.user.id)
        .maybeSingle();

      if (existing?.cloudinary_avatar_id && existing.cloudinary_avatar_id !== publicId) {
        await cloudinary.uploader.destroy(existing.cloudinary_avatar_id, {
          resource_type: 'image',
        });
      }
    } catch (cleanupErr) {
      // Non-fatal — just log and continue
      console.warn('Old avatar cleanup failed:', cleanupErr.message);
    }

    // Save the new avatar URL + public_id to Supabase
    const { data: user, error } = await supabase
      .from('users')
      .update({
        avatar: avatarUrl,
        cloudinary_avatar_id: publicId || null,
      })
      .eq('id', req.user.id)
      .select('id, username, email, avatar')
      .single();

    if (error) throw error;

    res.json({
      success: true,
      avatar: user.avatar,
      user: {
        id: user.id,
        username: user.username,
        email: user.email,
        avatar: user.avatar,
      },
    });
  } catch (err) {
    console.error('saveAvatar error:', err);
    res.status(500).json({ success: false, message: 'Failed to save avatar' });
  }
};

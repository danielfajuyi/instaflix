import { api } from './api';

/**
 * Uploads an image file directly to Cloudinary using a backend-signed request.
 *
 * Flow:
 *   1. Ask our backend for a signed payload (signature, timestamp, api_key, etc.)
 *   2. POST the file + signature directly to Cloudinary from the browser
 *   3. POST the resulting secure_url back to our backend to save in Supabase
 *
 * @param {File} file - The image File object from an <input type="file">
 * @param {function} onProgress - Optional callback(percent: number)
 * @returns {Promise<{ avatar: string, user: object }>}
 */
export async function uploadAvatar(file, onProgress) {
  // ── Step 1: Get a signed upload payload from our backend ─────────────────
  const { data: sig } = await api.get('/upload/signature');
  // sig = { signature, timestamp, apiKey, cloudName, folder }

  // ── Step 2: Upload directly from the browser to Cloudinary ───────────────
  const formData = new FormData();
  formData.append('file', file);
  formData.append('api_key', sig.apiKey);
  formData.append('timestamp', sig.timestamp);
  formData.append('signature', sig.signature);
  formData.append('folder', sig.folder);
  formData.append('overwrite', 'true');
  formData.append('resource_type', 'image');
  formData.append('transformation', 'w_200,h_200,c_fill,g_face,q_auto,f_auto');

  const uploadUrl = `https://api.cloudinary.com/v1_1/${sig.cloudName}/image/upload`;

  const xhr = new XMLHttpRequest();

  const cloudinaryResult = await new Promise((resolve, reject) => {
    xhr.open('POST', uploadUrl);

    if (onProgress) {
      xhr.upload.addEventListener('progress', (e) => {
        if (e.lengthComputable) {
          onProgress(Math.round((e.loaded / e.total) * 100));
        }
      });
    }

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(JSON.parse(xhr.responseText));
      } else {
        const err = JSON.parse(xhr.responseText);
        reject(new Error(err?.error?.message || 'Cloudinary upload failed'));
      }
    };

    xhr.onerror = () => reject(new Error('Network error during upload'));
    xhr.send(formData);
  });

  // ── Step 3: Persist the returned URL in Supabase via our backend ─────────
  const { data } = await api.post('/upload/avatar', {
    avatarUrl: cloudinaryResult.secure_url,
    publicId: cloudinaryResult.public_id,
  });

  return data; // { success, avatar, user }
}

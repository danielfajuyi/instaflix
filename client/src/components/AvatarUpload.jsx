import React, { useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Camera, Loader } from 'lucide-react';
import { toast } from 'react-hot-toast';
import { uploadAvatar } from '../lib/cloudinary';
import { useAuth } from '../contexts/AuthContext';

const MAX_SIZE_MB = 5;

/**
 * Renders the user's avatar (or initials fallback) with an overlay camera
 * icon on hover. Clicking opens a file picker; selecting a file uploads it
 * directly to Cloudinary (via a backend-signed request) and updates the user
 * in context.
 *
 * @param {object} props
 * @param {string} [props.className] - Extra classes for the outer wrapper
 * @param {string} [props.size='md'] - 'sm' | 'md' | 'lg'
 */
const AvatarUpload = ({ className = '', size = 'md' }) => {
  const { user, refreshUser } = useAuth();
  const fileRef = useRef(null);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);

  const sizeClasses = {
    sm: 'w-8 h-8 text-xs',
    md: 'w-10 h-10 text-sm',
    lg: 'w-20 h-20 text-2xl',
  };

  const handleFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Client-side validation
    if (!file.type.startsWith('image/')) {
      toast.error('Please select an image file');
      return;
    }
    if (file.size > MAX_SIZE_MB * 1024 * 1024) {
      toast.error(`Image must be smaller than ${MAX_SIZE_MB} MB`);
      return;
    }

    setUploading(true);
    setProgress(0);

    try {
      await uploadAvatar(file, setProgress);
      await refreshUser(); // pull the new avatar into AuthContext
      toast.success('Avatar updated!');
    } catch (err) {
      console.error('Avatar upload failed:', err);
      toast.error(err.message || 'Upload failed — please try again');
    } finally {
      setUploading(false);
      setProgress(0);
      // Reset input so selecting the same file again works
      e.target.value = '';
    }
  };

  const initials = (user?.username || user?.email || '?')
    .slice(0, 2)
    .toUpperCase();

  return (
    <div className={`relative inline-block ${className}`}>
      {/* Hidden file input */}
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleFileChange}
        disabled={uploading}
      />

      {/* Avatar circle */}
      <motion.button
        onClick={() => !uploading && fileRef.current?.click()}
        className={`relative ${sizeClasses[size]} rounded-full overflow-hidden border-2 border-netflix-gray hover:border-netflix-red transition-colors focus:outline-none focus:ring-2 focus:ring-netflix-red`}
        whileHover={{ scale: uploading ? 1 : 1.05 }}
        title="Change avatar"
        disabled={uploading}
        aria-label="Upload avatar"
      >
        {/* Avatar image or initials */}
        {user?.avatar ? (
          <img
            src={user.avatar}
            alt={user.username || 'Avatar'}
            className="w-full h-full object-cover"
          />
        ) : (
          <div className="w-full h-full bg-netflix-red flex items-center justify-center font-bold text-white">
            {initials}
          </div>
        )}

        {/* Camera overlay */}
        {!uploading && (
          <motion.div
            className="absolute inset-0 bg-black bg-opacity-50 flex items-center justify-center opacity-0 hover:opacity-100 transition-opacity"
            aria-hidden
          >
            <Camera className="w-1/3 h-1/3 text-white" />
          </motion.div>
        )}

        {/* Upload spinner */}
        {uploading && (
          <div className="absolute inset-0 bg-black bg-opacity-70 flex items-center justify-center">
            <Loader className="w-1/3 h-1/3 text-white animate-spin" />
          </div>
        )}
      </motion.button>

      {/* Progress bar (only while uploading and size=lg) */}
      {uploading && size === 'lg' && (
        <div className="absolute -bottom-5 left-0 right-0 h-1 bg-netflix-gray rounded-full overflow-hidden">
          <motion.div
            className="h-full bg-netflix-red"
            initial={{ width: 0 }}
            animate={{ width: `${progress}%` }}
            transition={{ ease: 'linear' }}
          />
        </div>
      )}
    </div>
  );
};

export default AvatarUpload;

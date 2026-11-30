import express from 'express';
import { getUploadSignature, saveAvatar } from '../controllers/uploadController.js';
import { authenticateUser } from '../middleware/auth.js';

const router = express.Router();

// All upload routes require a logged-in user
router.use(authenticateUser);

// GET /api/upload/signature
// Returns a signed payload the client uses to upload directly to Cloudinary
router.get('/signature', getUploadSignature);

// POST /api/upload/avatar
// Saves the Cloudinary URL returned after a successful direct upload
router.post('/avatar', saveAvatar);

export default router;

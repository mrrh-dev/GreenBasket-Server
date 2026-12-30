import { Router } from 'express';
import { z } from 'zod';
import { currentUser, requireAuth } from '../middleware/auth.js';
import { User } from '../models/Users.js';

const router = Router();
router.use(requireAuth());

const photoURL = z.union([z.url({ protocol: /^https?$/ }), z.literal('')]);

const profileBody = z.strictObject({
  name: z.string().trim().min(2).optional(),
  photoURL: photoURL.optional(),
  phone: z.string().trim().max(20).optional(),
  address: z.string().trim().max(300).optional(),
});

router.get('/', async (req, res) => {
  res.json(await User.findById(currentUser(req).id));
});

router.patch('/', async (req, res) => {
  const data = profileBody.parse(req.body);
  const update: Record<string, unknown> = {};
  if (data.name !== undefined) update.name = data.name;
  if (data.phone !== undefined) update.phone = data.phone;
  if (data.address !== undefined) update.address = data.address;
  if (data.photoURL !== undefined) {
    update.photoURL = data.photoURL;
    // Keep BetterAuth's `image` field in sync so the session user shows the new photo.
    update.image = data.photoURL || null;
  }
  res.json(
    await User.findByIdAndUpdate(currentUser(req).id, update, { new: true }),
  );
});

export default router;

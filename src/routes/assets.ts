import { Router, json } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { env } from '../config/env.js';
import { requireAuth } from '../middleware/auth.js';
import { askAssistant } from '../services/assistant.js';
import { HttpError } from '../utils/http.js';

/** Endpoints that call a third party: image hosting and the AI assistant. */
const router = Router();

router.post(
  '/uploads',
  requireAuth('manager', 'admin'),
  json({ limit: '4mb' }),
  async (req, res) => {
    const { image } = z
      .object({
        image: z
          .string()
          .regex(
            /^data:image\/(png|jpe?g|webp);base64,/,
            'Use PNG, JPG or WEBP',
          ),
      })
      .parse(req.body);

    const form = new URLSearchParams({
      image: image.slice(image.indexOf(',') + 1),
    });
    const response = await fetch(
      `https://api.imgbb.com/1/upload?key=${env.IMGBB_API_KEY}`,
      {
        method: 'POST',
        body: form,
        signal: AbortSignal.timeout(20_000),
      },
    );
    if (!response.ok)
      throw new HttpError(502, 'Image upload failed. Please try again');

    const result = (await response.json()) as { data: { url: string } };
    res.status(201).json({ url: result.data.url });
  },
);

const aiLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 8,
  keyGenerator: (req) => req.user?.id ?? ipKeyGenerator(req.ip ?? ''),
  message: { message: 'You are sending messages too quickly. Wait a minute' },
});

router.post('/ai/chat', requireAuth(), aiLimiter, json(), async (req, res) => {
  const { messages } = z
    .object({
      messages: z
        .array(
          z.object({
            role: z.enum(['user', 'assistant']),
            text: z.string().min(1).max(1500),
          }),
        )
        .min(1)
        .max(12)
        .refine(
          (list) => list.at(-1)?.role === 'user',
          'End with your question',
        ),
    })
    .parse(req.body);

  res.json(await askAssistant(messages));
});

export default router;

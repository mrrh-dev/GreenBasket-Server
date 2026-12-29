import { isValidObjectId } from 'mongoose';
import { z } from 'zod';

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export const objectId = z.string().refine((value) => isValidObjectId(value), 'Invalid id');

export const pageQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(10),
});

export function paginated<T>(items: T[], total: number, page: number, limit: number) {
  return { items, total, page, pages: Math.max(1, Math.ceil(total / limit)) };
}

export function idParam(value: unknown) {
  const result = objectId.safeParse(value);
  if (!result.success) throw new HttpError(404, 'Not found');
  return result.data;
}

export const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

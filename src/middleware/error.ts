import type { ErrorRequestHandler } from 'express';
import { ZodError } from 'zod';
import { HttpError } from '../utils/http.js';

export const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
  if (error instanceof ZodError) {
    const issue = error.issues[0];
    res
      .status(400)
      .json({
        message: `${issue.path.join('.') || 'Input'}: ${issue.message}`,
      });
    return;
  }
  if (error instanceof HttpError) {
    res.status(error.status).json({ message: error.message });
    return;
  }
  if (error?.code === 11000) {
    res.status(409).json({ message: 'That record already exists' });
    return;
  }
  if (error?.type === 'entity.too.large') {
    res.status(413).json({ message: 'The upload is too large' });
    return;
  }

  console.error(error);
  res.status(500).json({ message: 'Something went wrong. Please try again' });
};

import type { Request, Response } from 'express';
import { createApiApp } from './app';

// Vercel Serverless Function entry point (bundled to api/index.js via esbuild)
let handler: ((req: Request, res: Response) => unknown) | null = null;
let initError: string | null = null;

try {
  handler = createApiApp();
} catch (err) {
  initError = err instanceof Error ? err.message : String(err);
  console.error(JSON.stringify({ ts: new Date().toISOString(), level: 'error', event: 'vercel_init_failed', error: initError }));
}

export default function vercelHandler(req: Request, res: Response) {
  if (initError || !handler) {
    res.status(500).json({
      error: 'FUN AI API failed to initialize on the server.',
      details: initError || 'Unknown startup error',
    });
    return;
  }
  return handler(req, res);
}

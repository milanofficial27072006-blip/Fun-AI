import { createApiApp } from '../server/app';

// Vercel Serverless Function entry point (handles all /api/* requests via vercel.json rewrites)
const app = createApiApp();

export default app;

import { env } from './env.js';

// FRONTEND_URL may hold one origin or several, separated by commas.
export const allowedOrigins = (env.frontendUrl || '')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

export const corsOptions = {
  origin: allowedOrigins, // empty list = no cross-origin access (fails closed)
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With'],
};
import express from 'express';
import cors from 'cors';
import { corsOptions } from './config/cors.js';
import routes from './routes.js';
import { notFound } from './middlewares/notFound.js';
import { errorHandler } from './middlewares/errorHandler.js';
import cookieParser from 'cookie-parser';
import { env } from './config/env.js';
import { securityHeaders } from './middlewares/securityHeaders.js';

const app = express();

app.set('trust proxy', 1);

app.disable('x-powered-by');
app.set('trust proxy', env.trustProxy);

app.use(securityHeaders);
app.use(cors(corsOptions));
app.use(express.json({ limit: '8mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));
app.use(cookieParser());

app.use('/api', routes);

app.use(notFound);
app.use(errorHandler);

export default app;

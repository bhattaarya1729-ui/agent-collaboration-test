import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { config } from './lib/config.js';
import { prisma } from './lib/db.js';
import { errorHandler, notFoundHandler } from './lib/errors.js';
import { asyncHandler, requestIdMiddleware } from './lib/http.js';
import { authRouter } from './modules/auth/routes.js';
import { productsRouter } from './modules/products/routes.js';
import { publicRouter } from './modules/public/routes.js';
import { storesRouter } from './modules/stores/routes.js';
import { invitationsRouter } from './modules/invitations/routes.js';
import { categoriesRouter } from './modules/categories/routes.js';
import { customersRouter } from './modules/customers/routes.js';
import { checkoutRouter, ordersRouter, publicCommerceRouter } from './modules/commerce/routes.js';
import {
  ordersRefundRouter,
  paymentsRouter,
  publicPaymentsRouter,
  webhooksRouter,
} from './modules/payments/routes.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(helmet());
  app.use(requestIdMiddleware);
  app.use(
    cors({
      origin(origin, callback) {
        // Non-browser clients send no Origin; browser origins must be allowlisted.
        if (!origin || config.corsOrigins.includes(origin)) callback(null, true);
        else callback(null, false);
      },
      credentials: true,
    }),
  );
  // CSRF defence-in-depth alongside SameSite=Lax cookies: state-changing
  // browser requests from a non-allowlisted Origin are rejected.
  app.use((req, res, next) => {
    // Webhooks are server-to-server, signature-verified; no Origin check.
    if (req.path.startsWith('/api/v1/webhooks/')) return next();
    const origin = req.header('origin');
    if (origin && !['GET', 'HEAD', 'OPTIONS'].includes(req.method) && !config.corsOrigins.includes(origin)) {
      res.status(403).json({
        error: { code: 'FORBIDDEN', message: 'Origin not allowed.', details: null },
        requestId: req.requestId,
      });
      return;
    }
    next();
  });
  app.use(
    express.json({
      limit: '256kb',
      verify: (req, _res, buf) => {
        // Raw body retained for webhook HMAC verification (never re-serialize).
        (req as express.Request & { rawBody?: Buffer }).rawBody = Buffer.from(buf);
      },
    }),
  );
  app.use(cookieParser());

  app.get(
    '/health',
    asyncHandler(async (_req, res) => {
      await prisma.$queryRaw`SELECT 1`;
      res.json({ status: 'ok', database: 'ok' });
    }),
  );

  const v1 = express.Router();
  v1.use('/auth', authRouter);
  v1.use('/stores', storesRouter);
  v1.use('/products', productsRouter);
  v1.use('/categories', categoriesRouter);
  v1.use('/invitations', invitationsRouter);
  v1.use('/customers', customersRouter);
  v1.use('/orders', ordersRouter);
  v1.use('/orders', ordersRefundRouter);
  v1.use('/payments', paymentsRouter);
  v1.use('/webhooks', webhooksRouter);
  v1.use('/checkout', checkoutRouter);
  v1.use('/public', publicRouter);
  v1.use('/public', publicCommerceRouter);
  v1.use('/public', publicPaymentsRouter);
  app.use('/api/v1', v1);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}

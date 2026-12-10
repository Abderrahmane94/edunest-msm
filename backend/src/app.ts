import { errorHandler } from './middleware/error.middleware';
import express, { Request, Response, NextFunction } from 'express';
import path from 'path';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { authMiddleware } from './middleware/auth.middleware';
import { tenancyMiddleware } from './middleware/tenancy.middleware';
import { requireSchoolContext } from './middleware/school-context.middleware';
import { errorResponse } from './utils/response';
import { verifyUploadPath } from './services/cloudinary.service';
import { checkDatabase } from './lib/db-health';
import authRoutes from './modules/auth/auth.routes';
import schoolRoutes from './modules/schools/schools.routes';
import demoRoutes from './modules/demos/demos.routes';
import orderRoutes from './modules/orders/orders.routes';
import userRoutes from './modules/users/users.routes';
import staffRoutes from './modules/staff/staff.routes';
import academicYearRoutes from './modules/academic-years/academic-years.routes';
import classroomRoutes from './modules/classrooms/classrooms.routes';
import childrenRoutes from './modules/children/children.routes';
import roomRoutes from './modules/rooms/rooms.routes';
import inventoryRoutes from './modules/inventory/inventory.routes';
import equipmentRoutes from './modules/equipment/equipment.routes';
import substitutionRoutes from './modules/substitutions/substitutions.routes';
import cashDeskRoutes from './modules/cash-desks/cash-desks.routes';
import accessRoutes from './modules/access/access.routes';
import attendanceRoutes from './modules/attendance/attendance.routes';
import communicationRoutes from './modules/communication/communication.routes';
import notificationRoutes from './modules/notifications/notifications.routes';
import adminRoutes from './modules/admin/admin.routes';
import billingRoutes from './modules/billing/billing.routes';
import trashRoutes from './modules/trash/trash.routes';
import timetableRoutes from './modules/timetable/timetable.routes';
import payrollRoutes from './modules/payroll/payroll.routes';
import paymentRoutes from './modules/payments';
import documentRoutes from './modules/documents/documents.routes';
import planningRoutes from './modules/planning/planning.routes';
import programRoutes from './modules/programs/programs.routes';
import associationRoutes from './modules/associations/associations.routes';

const app = express();

// Behind the host's proxies every request comes from the proxy's address:
// without this, the rate limits below would be one counter for everybody.
// The number of proxies in front (TRUST_PROXY_HOPS); never more than there
// really are, or a visitor could pass for another address.
const proxyHops = Number(process.env.TRUST_PROXY_HOPS ?? (process.env.NODE_ENV === 'production' ? 1 : 0));
if (Number.isInteger(proxyHops) && proxyHops > 0) app.set('trust proxy', proxyHops);

// Said once, to set TRUST_PROXY_HOPS right: how many addresses the proxies hand over.
let proxyChainSaid = false;
app.use((req, _res, next) => {
  if (!proxyChainSaid && req.headers['x-forwarded-for']) {
    proxyChainSaid = true;
    const chain = String(req.headers['x-forwarded-for']).split(',').length;
    console.log(`[Kiddoo] X-Forwarded-For carries ${chain} address(es); trusting ${proxyHops} proxy hop(s)`);
  }
  next();
});

// Security headers
app.use(helmet());

// The landing pages (Kiddoo's site, the Shopify page) send their orders from their own address.
// Answered first, so the app's own CORS list below stays the app's.
const landingOrigins = (process.env.LANDING_ORIGINS || 'https://kiddooschool.com,https://www.kiddooschool.com,https://danubee.online,https://kdamvs-4z.myshopify.com')
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);
app.use('/api/orders/public', cors({ origin: landingOrigins, methods: ['POST'], credentials: false }));

// CORS configuration
app.use(
  cors({
    origin: (process.env.FRONTEND_URL || 'http://localhost:5173').split(',').concat(['http://localhost:5174']),
    credentials: true,
  }),
);

// Body parsing. The receipt email carries the receipt PDF (base64), so that
// one route accepts a larger body; everything else keeps the 100 KB default.
app.use(/^\/api\/payments\/records\/[^/]+\/receipt\/email$/, express.json({ limit: '4mb' }));
app.use(/^\/api\/payments\/children\/[^/]+\/statement\/email$/, express.json({ limit: '4mb' }));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Serve uploaded files behind a signed, expiring URL (see cloudinaryService.generateSignedUrl)
function verifyUploadsAccess(req: Request, res: Response, next: NextFunction): void {
  const publicId = req.path.replace(/^\//, '');
  const expires = Number(req.query.expires);
  const token = typeof req.query.token === 'string' ? req.query.token : '';

  if (!token || !verifyUploadPath(publicId, expires, token)) {
    res.status(403).json(errorResponse('FORBIDDEN', 'Invalid or expired file link'));
    return;
  }
  // Shown by the app from its own address (an <img>): a signed link, so it may cross origins.
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  next();
}

app.use('/uploads', verifyUploadsAccess, express.static(path.join(__dirname, '..', 'uploads')));

// Health check (no auth required). The host restarts the service on it, so it
// leaves the database out: a database outage is not cured by a restart.
app.get('/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// For an outside monitor: whether the database answers (503 when it does not).
app.get('/health/db', async (_req, res) => {
  const db = await checkDatabase();
  res.status(db.ok ? 200 : 503).json({ status: db.ok ? 'ok' : 'down', ...db });
});

// Rate limiter: 100 requests per minute per IP
const rateLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  // Per address: a school's whole office often shares one connection.
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  message: errorResponse('RATE_LIMIT_EXCEEDED', 'Too many requests, please try again later'),
});

// Stricter limiter for credential-guessing-prone endpoints (login, password reset).
// Relaxed under NODE_ENV=test so E2E suites can log in repeatedly without tripping it.
const authRateLimitOptions = {
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: process.env.NODE_ENV === 'test' ? 1000 : 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: errorResponse('RATE_LIMIT_EXCEEDED', 'Too many attempts, please try again later'),
};

// Login counts failed attempts only: a school's staff and parents often share
// one IP, and counting successful logins locked them all out after 10
// sign-ins. (Password reset can't do the same — it answers success for every
// email, so it would never count anything.)
const loginRateLimiter = rateLimit({ ...authRateLimitOptions, skipSuccessfulRequests: true });
const passwordResetRateLimiter = rateLimit(authRateLimitOptions);

// Global middleware stack for /api routes (applied in order)
app.use('/api/auth/login', loginRateLimiter);
app.use('/api/auth/password-reset', passwordResetRateLimiter);
app.use('/api', rateLimiter);
app.use('/api', authMiddleware);
app.use('/api', tenancyMiddleware);

// API routes. A school's own routes go through requireSchoolContext: the
// platform account (no school) gets a clear 400 there instead of a 500.
const school = requireSchoolContext();
app.use('/api/auth', authRoutes);
app.use('/api/schools', schoolRoutes);
app.use('/api/demos', demoRoutes);
// The landing pages' orders: left without an account, read by the platform only.
app.use('/api/orders', orderRoutes);
// The platform manages the associations; their officers read their clubs' figures.
app.use('/api/associations', associationRoutes);
app.use('/api/users', userRoutes);
app.use('/api/staff', school, staffRoutes);
app.use('/api/academic-years', school, academicYearRoutes);
app.use('/api/classrooms', school, classroomRoutes);
app.use('/api/rooms', school, roomRoutes);
app.use('/api/inventory', school, inventoryRoutes);
app.use('/api/equipment', school, equipmentRoutes);
app.use('/api/substitutions', school, substitutionRoutes);
app.use('/api/cash-desks', school, cashDeskRoutes);
app.use('/api/documents', school, documentRoutes);
app.use('/api/planning', school, planningRoutes);
// The day's program of each class: the activity library, the day template, the programs.
app.use('/api/programs', school, programRoutes);
// Everyone reads their own rights (/me), the platform account included.
app.use('/api/access-profiles', requireSchoolContext({ except: [/^\/me\/?$/] }), accessRoutes);
app.use('/api/children', school, childrenRoutes);
app.use('/api/attendance', school, attendanceRoutes);
app.use('/api/communication', school, communicationRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/admin', requireSchoolContext({ except: [/^\/platform-stats\/?$/] }), adminRoutes);
app.use('/api/billing', billingRoutes);
app.use('/api/trash', trashRoutes);
app.use('/api/timetable', school, timetableRoutes);
app.use('/api/payroll', school, payrollRoutes);
// The branches and their billing setup take the school in the body for the platform account.
app.use('/api/payments', requireSchoolContext({ except: [/^\/branches(\/[^/]+(\/config)?)?\/?$/] }), paymentRoutes);

// 404 handler for unmatched routes
app.use((_req: Request, res: Response) => {
  res.status(404).json(errorResponse('NOT_FOUND', 'The requested resource was not found'));
});

// Global error handler (uploads too large, duplicates, bad JSON... get a proper answer)
app.use(errorHandler);

export default app;

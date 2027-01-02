// Load environment variables from .env
require('dotenv/config');

// Import Express
const express = require('express');

// Import CORS
const cors = require('cors');

// Import session libraries
const session = require('express-session');
const MemoryStore = require('memorystore')(session);

// Import authentication routes
const authRoutes = require('./routes/auth.route');
const userRoutes = require('./routes/user.route');
const itemRoutes = require('./routes/item.route');
const batchRoutes = require('./routes/batch.route');
const stockMovementRoutes = require('./routes/stock-movement.route');
const flockRoutes = require('./routes/flock.route');
const healthRoutes = require('./routes/health.route');
const dashboardRoutes = require('./routes/dashboard.route');
const feedRuleRoutes = require('./routes/feed-rule.route');
const supplierRoutes = require('./routes/supplier.route');
const analysisRunRoutes = require('./routes/analysis-run.route');
const purchasePlanRoutes = require('./routes/purchase-plan.route');

// Create an Express application
const app = express();

// Parse incoming JSON requests
app.use(express.json());

const configuredOrigins = (process.env.CORS_ORIGIN || '')
    .split(',')
    .map(origin => origin.trim())
    .filter(Boolean);
const developmentOrigins = [
    'http://localhost:3000',
    'http://127.0.0.1:3000',
    'http://localhost:5173',
    'http://127.0.0.1:5173'
];
const isOriginAllowed = (origin) => {
    if (!origin) return true;
    const allowedOrigins = process.env.NODE_ENV === 'production'
        ? configuredOrigins
        : [...configuredOrigins, ...developmentOrigins];
    return allowedOrigins.includes(origin);
};

app.use(cors({
    credentials: true,
    origin: (origin, callback) => {
        callback(null, isOriginAllowed(origin));
    }
}));

app.use((req, res, next) => {
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) &&
        req.headers.origin &&
        !isOriginAllowed(req.headers.origin)) {
        return res.status(403).json({
            error: {
                code: 'FORBIDDEN_ORIGIN',
                message: 'Request origin is not allowed.'
            }
        });
    }
    next();
});

// Configure session middleware
app.use(
    session({
        // Secret used to sign the session cookie (ini line yang ngebuat middleware/system kita pake system cookie dan bukan bearer token)
        secret: process.env.SESSION_SECRET || 'development-session-secret-change-me',

        // Use MemoryStore to store sessions temporarily
        store: new MemoryStore({
            checkPeriod: 86400000 // Clean expired sessions every 24 hours
        }),

        // Don't save sessions that haven't changed
        resave: false,

        // Don't create sessions for visitors who haven't logged in
        saveUninitialized: false,

        // Cookie configuration
        cookie: {
            httpOnly: true,
            secure: process.env.COOKIE_SECURE === 'true' ||
                process.env.NODE_ENV === 'production',
            sameSite: process.env.COOKIE_SAME_SITE || 'lax',
            maxAge: 8 * 60 * 60 * 1000 // 8 hours
        }
    })
);

// Routes
app.use('/api/v1/health', healthRoutes);
app.use('/api/v1/auth', authRoutes);
app.use('/api/v1/users', userRoutes);
app.use('/api/v1/items', itemRoutes);
app.use('/api/v1/batches', batchRoutes);
app.use('/api/v1/stock-movements', stockMovementRoutes);
app.use('/api/v1/flocks', flockRoutes);
app.use('/api/v1/dashboard', dashboardRoutes);
app.use('/api/v1', feedRuleRoutes);
app.use('/api/v1/suppliers', supplierRoutes);
app.use('/api/v1/analysis-runs', analysisRunRoutes);
app.use('/api/v1/purchase-plans', purchasePlanRoutes);

// Handle all errors as JSON responses
app.use((error, req, res, next) => {
    if (res.headersSent) {
        return next(error);
    }

    let statusCode = error.statusCode || error.status || 500;
    let code = error.code || 'INTERNAL_ERROR';
    let message = 'An unexpected error occurred.';

    if (error.code === 'P2002') {
        statusCode = 409;
        const target = String(error.meta?.target || '').toLowerCase();
        if (target.includes('email')) {
            code = 'DUPLICATE_EMAIL';
            message = 'Email address is already registered.';
        } else if (target.includes('batch')) {
            code = 'DUPLICATE_BATCH';
            message = 'A batch with this code already exists.';
        } else {
            code = 'IDEMPOTENCY_CONFLICT';
            message = 'A record with this value already exists.';
        }
    } else if (error.code === 'P2025') {
        statusCode = 404;
        code = 'NOT_FOUND';
        message = 'Record not found.';
    } else if (error.code === 'P2003') {
        statusCode = 404;
        code = 'NOT_FOUND';
        message = 'A referenced record was not found.';
    } else if (error.type === 'entity.parse.failed') {
        statusCode = 400;
        code = 'INVALID_INPUT';
        message = 'Request body contains invalid JSON.';
    } else if (statusCode >= 400 && statusCode < 600 && error.code) {
        code = error.code || 'BAD_REQUEST';
        message = error.message || 'The request could not be processed.';
    }

    if (statusCode >= 500) {
        console.error(error);
    }

    const response = {
        error: {
            code,
            message
        }
    };
    if (error.details) response.error.details = error.details;

    return res.status(statusCode).json(response);
});

// Export the Express application
module.exports = app;
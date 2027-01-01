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

app.use(cors({
    credentials: true,
    origin: (origin, callback) => {
        if (!origin) {
            return callback(null, true);
        }

        const allowedOrigins = process.env.NODE_ENV === 'production'
            ? configuredOrigins
            : [...configuredOrigins, ...developmentOrigins];

        return callback(null, allowedOrigins.includes(origin));
    }
}));

// Configure session middleware
app.use(
    session({
        // Secret used to sign the session cookie (ini line yang ngebuat middleware/system kita pake system cookie dan bukan bearer token)
        secret: process.env.SESSION_SECRET,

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

// Export the Express application
module.exports = app;
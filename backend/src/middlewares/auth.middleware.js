// Import Prisma database connection
const prisma = require('../lib/prisma');

 // Middleware to check whether the user is authenticated
const requireAuth = async (req, res, next) => {
    try {
        // Check whether the session contains a user ID
        if (!req.session || !req.session.userId) {
            return res.status(401).json({
                error: {
                    code: 'AUTH_REQUIRED',
                    message: 'Authentication is required.'
                }
            });
        }

        // Find the authenticated user in the database
        const user = await prisma.user.findUnique({
            where: {
                id: req.session.userId
            },
            select: {
                id: true,
                isActive: true
            }
        });

        // Reject missing or inactive accounts
        if (!user || !user.isActive) {
            return res.status(401).json({
                error: {
                    code: 'AUTH_REQUIRED',
                    message: 'Authentication is required.'
                }
            });
        }

        // Allow authenticated and active users to continue
        next();

    } catch (error) {
        // Pass unexpected errors to Express error handling
        next(error);
    }
};

// Middleware to check whether the user is an owner
const requireOwner = async (req, res, next) => {
    try {
        // Find the authenticated user in the database
        const user = await prisma.user.findUnique({
            where: {
                id: req.session.userId
            }
        });

        // Reject if the user does not exist or is inactive
        if (!user || !user.isActive) {
            return res.status(401).json({
                error: {
                    code: 'AUTH_REQUIRED',
                    message: 'Authentication is required.'
                }
            });
        }

        // Reject users who are not owners
        if (user.role !== 'owner') {
            return res.status(403).json({
                error: {
                    code: 'FORBIDDEN_ROLE',
                    message: 'Only owners can perform this action.'
                }
            });
        }

        // Allow owners to continue
        next();

    } catch (error) {
        // Pass unexpected errors to Express error handling
        next(error);
    }
};

// Export the authentication middleware
module.exports = {
    requireAuth,
    requireOwner
};

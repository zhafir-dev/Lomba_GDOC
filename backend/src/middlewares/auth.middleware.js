const prisma = require('../lib/prisma');

const authRequired = (res) => res.status(401).json({
    error: {
        code: 'AUTH_REQUIRED',
        message: 'Authentication is required.'
    }
});

const getAuthenticatedUser = (req) => {
    if (!req.session?.userId) {
        return null;
    }

    return prisma.user.findUnique({
        where: { id: req.session.userId },
        select: {
            id: true,
            name: true,
            email: true,
            role: true,
            isActive: true
        }
    });
};

const requireAuth = async (req, res, next) => {
    try {
        if (!req.session?.userId) {
            return authRequired(res);
        }

        const user = await getAuthenticatedUser(req);

        if (!user || !user.isActive) {
            if (req.session) {
                req.session.destroy(() => {});
            }
            return authRequired(res);
        }

        req.authUser = user;
        next();
    } catch (error) {
        next(error);
    }
};

const requireOwner = async (req, res, next) => {
    try {
        if (!req.session?.userId) {
            return authRequired(res);
        }

        const user = await getAuthenticatedUser(req);

        if (!user || !user.isActive) {
            if (req.session) {
                req.session.destroy(() => {});
            }
            return authRequired(res);
        }

        if (user.role !== 'owner') {
            return res.status(403).json({
                error: {
                    code: 'FORBIDDEN_ROLE',
                    message: 'Only owners can perform this action.'
                }
            });
        }

        req.authUser = user;
        next();
    } catch (error) {
        next(error);
    }
};

module.exports = {
    requireAuth,
    requireOwner
};

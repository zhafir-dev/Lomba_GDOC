// Middleware to check whether the user is authenticated
const requireAuth = (req, res, next) => {

    // Check whether the session contains a user ID
    if (!req.session || !req.session.userId) {
        return res.status(401).json({
            error: {
                code: 'AUTH_REQUIRED',
                message: 'Authentication is required.'
            }
        });
    }

    // Continue to the next middleware or controller
    next();
};

// Export the authentication middleware
module.exports = {
    requireAuth
};

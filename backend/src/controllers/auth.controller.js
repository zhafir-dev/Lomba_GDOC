// Import Prisma database connection
const prisma = require('../lib/prisma');

// Import bcryptjs for password comparison
const bcrypt = require('bcryptjs');

// Handle POST /auth/login
const login = async (req, res, next) => {
    try {
        // Get email and password from request body
        const { email, password } = req.body;

        // Validate input
        if (
            typeof email !== 'string' ||
            typeof password !== 'string' ||
            !email.trim() ||
            !password
        ) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'Email and password are required.'
                }
            });
        }

        // Normalize email
        const normalizedEmail = email.trim().toLowerCase();

        // Find user by email
        const user = await prisma.user.findUnique({
            where: {
                email: normalizedEmail
            }
        });

        // Reject invalid credentials or inactive accounts
        if (!user || !user.isActive) {
            return res.status(401).json({
                error: {
                    code: 'INVALID_CREDENTIALS',
                    message: 'Invalid email or password.'
                }
            });
        }

        // Compare submitted password with stored password hash
        const passwordMatches = await bcrypt.compare(
            password,
            user.passwordHash
        );

        // Reject incorrect password
        if (!passwordMatches) {
            return res.status(401).json({
                error: {
                    code: 'INVALID_CREDENTIALS',
                    message: 'Invalid email or password.'
                }
            });
        }

        // Regenerate session to prevent session fixation
        req.session.regenerate((error) => {
            if (error) {
                return next(error);
            }

            // Store the authenticated user's ID in the session
            req.session.userId = user.id;

            // Save the session before sending the response
            req.session.save((error) => {
                if (error) {
                    return next(error);
                }

                // Return user information without passwordHash
                return res.status(200).json({
                    data: {
                        user: {
                            id: user.id,
                            name: user.name,
                            email: user.email,
                            role: user.role,
                            isActive: user.isActive
                        }
                    }
                });
            });
        });

    } catch (error) {
        // Pass unexpected errors to Express error handling
        next(error);
    }
};

// Handle GET /auth/me
const getMe = async (req, res, next) => {
    try {
        // Find the currently authenticated user
        const user = await prisma.user.findUnique({
            where: {
                id: req.session.userId
            }
        });

        // Reject if the user no longer exists or is inactive
        if (!user || !user.isActive) {
            return res.status(401).json({
                error: {
                    code: 'AUTH_REQUIRED',
                    message: 'Authentication is required.'
                }
            });
        }

        // Return user information without passwordHash
        return res.status(200).json({
            data: {
                user: {
                    id: user.id,
                    name: user.name,
                    email: user.email,
                    role: user.role,
                    isActive: user.isActive
                }
            }
        });

    } catch (error) {
        // Pass unexpected errors to Express error handling
        next(error);
    }
};

// Handle POST /auth/logout
const logout = (req, res, next) => {

    // Destroy the current session on the server
    req.session.destroy((error) => {

        // Handle session destruction errors
        if (error) {
            return next(error);
        }

        // Clear the session cookie from the browser
        res.clearCookie('connect.sid', {
            httpOnly: true,
            secure: process.env.NODE_ENV === 'production',
            sameSite: 'lax',
            path: '/'
        });

        // Return 204 No Content after successful logout
        return res.status(204).send();
    });
};


// Export login controller
module.exports = {
    login,
    getMe,
    logout
};
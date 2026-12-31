
// Import Prisma database connection
const prisma = require('../lib/prisma');

// Import bcryptjs for password hashing
const bcrypt = require('bcryptjs');

// Handle POST /users
const createUser = async (req, res, next) => {
    try {
        // Get user information from the request body
        const { name, email, password, role } = req.body;

        // Validate required input types and values
        if (
            typeof name !== 'string' ||
            typeof email !== 'string' ||
            typeof password !== 'string' ||
            !name.trim() ||
            !email.trim() ||
            !password ||
            role !== 'staff'
        ) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'Valid name, email, password, and staff role are required.'
                }
            });
        }

        // Normalize the email address
        const normalizedEmail = email.trim().toLowerCase();

        // Validate email format
        const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

        if (!emailPattern.test(normalizedEmail)) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'Invalid email format.'
                }
            });
        }

        // Check minimum password length
        if (password.length < 12) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'Password must be at least 12 characters long.'
                }
            });
        }

        // Reject passwords exceeding bcrypt's 72-byte limit
        if (Buffer.byteLength(password, 'utf8') > 72) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'Password must not exceed 72 bytes.'
                }
            });
        }

        // Check whether the email is already registered
        const existingUser = await prisma.user.findUnique({
            where: {
                email: normalizedEmail
            }
        });

        // Reject duplicate email addresses
        if (existingUser) {
            return res.status(409).json({
                error: {
                    code: 'DUPLICATE_EMAIL',
                    message: 'Email address is already registered.'
                }
            });
        }

        // Hash the password before storing it
        const passwordHash = await bcrypt.hash(password, 12);

        // Create the staff account in the database
        const newUser = await prisma.user.create({
            data: {
                name: name.trim(),
                email: normalizedEmail,
                passwordHash,
                role: 'staff',
                isActive: true
            },
            // Select only safe fields for the response
            select: {
                id: true,
                name: true,
                email: true,
                role: true,
                isActive: true
            }
        });

        // Return the newly created user
        return res.status(201).json({
            data: {
                user: newUser
            }
        });

    } catch (error) {
        // Handle duplicate email errors caused by concurrent requests
        if (error.code === 'P2002') {
            return res.status(409).json({
                error: {
                    code: 'DUPLICATE_EMAIL',
                    message: 'Email address is already registered.'
                }
            });
        }

        // Pass unexpected errors to Express error handling
        next(error);
    }
};

// Export user controller
module.exports = {
    createUser
};

// Import Prisma database connection
const prisma = require('../lib/prisma');

// Import bcryptjs for password hashing
const bcrypt = require('bcryptjs');

// Handle POST /users
const createUser = async (req, res, next) => {
    try {
        // Get user information from the request body
        const { name, email, password, role } = req.body || {};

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

// Handle GET /users
const getUsers = async (req, res, next) => {
    try {
        // Get query parameters from the request URL
        const { role, isActive, q, page = '1', limit = '20' } = req.query;

        // Validate pagination parameters
        if (
            !/^[1-9]\d*$/.test(page) ||
            !/^[1-9]\d*$/.test(limit) ||
            Number(limit) > 100
        ) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'Invalid page or limit. Limit must be between 1 and 100.'
                }
            });
        }

        // Convert pagination parameters into numbers
        const pageNumber = Number(page);
        const limitNumber = Number(limit);

        // Validate role filter
        if (role !== undefined && !['owner', 'staff'].includes(role)) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'Role must be owner or staff.'
                }
            });
        }

        // Validate active status filter
        if (
            isActive !== undefined &&
            isActive !== 'true' &&
            isActive !== 'false'
        ) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'isActive must be true or false.'
                }
            });
        }

        // Prepare database filters
        const where = {};

        // Apply role filter
        if (role) {
            where.role = role;
        }

        // Apply active status filter
        if (isActive !== undefined) {
            where.isActive = isActive === 'true';
        }

        // Apply search filter
        if (q && q.trim()) {
            where.OR = [
                {
                    name: {
                        contains: q.trim(),
                        mode: 'insensitive'
                    }
                },
                {
                    email: {
                        contains: q.trim(),
                        mode: 'insensitive'
                    }
                }
            ];
        }

        // Calculate how many records to skip
        const skip = (pageNumber - 1) * limitNumber;

        // Get users and total matching records
        const [users, total] = await Promise.all([
            prisma.user.findMany({
                where,
                skip,
                take: limitNumber,
                orderBy: {
                    id: 'asc'
                },
                select: {
                    id: true,
                    name: true,
                    email: true,
                    role: true,
                    isActive: true,
                    createdAt: true
                }
            }),

            prisma.user.count({
                where
            })
        ]);

        // Return users and pagination metadata
        return res.status(200).json({
            data: users,
            meta: {
                page: pageNumber,
                limit: limitNumber,
                total
            }
        });

    } catch (error) {
        // Pass unexpected errors to Express error handling
        next(error);
    }
};


// Handle PATCH /users/:id
const updateUser = async (req, res, next) => {
    try {
        // Get the user ID from the URL
        const userId = req.params.id;

        // Validate the user ID
        if (!/^[1-9]\d*$/.test(userId)) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'User ID must be a positive integer.'
                }
            });
        }

        // Get the request body
        const body = req.body;

        // Validate the request body
        if (
            !body ||
            typeof body !== 'object' ||
            Array.isArray(body) ||
            Object.keys(body).length === 0
        ) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'A valid update request body is required.'
                }
            });
        }

        // Allow only name and isActive fields
        const allowedFields = ['name', 'isActive'];
        const providedFields = Object.keys(body);

        if (providedFields.some(field => !allowedFields.includes(field))) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'Only name and isActive can be updated.'
                }
            });
        }

        // Validate name if provided
        if (
            Object.hasOwn(body, 'name') &&
            (typeof body.name !== 'string' || !body.name.trim())
        ) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'Name must be a non-empty string.'
                }
            });
        }

        // Validate isActive if provided
        if (
            Object.hasOwn(body, 'isActive') &&
            typeof body.isActive !== 'boolean'
        ) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'isActive must be a boolean.'
                }
            });
        }

        // Find the target user
        const existingUser = await prisma.user.findUnique({
            where: {
                id: Number(userId)
            }
        });

        // Check whether the user exists
        if (!existingUser) {
            return res.status(404).json({
                error: {
                    code: 'NOT_FOUND',
                    message: 'User not found.'
                }
            });
        }

        // Only staff accounts can be updated
        if (existingUser.role !== 'staff') {
            return res.status(403).json({
                error: {
                    code: 'FORBIDDEN_ROLE',
                    message: 'Owner accounts cannot be updated through this endpoint.'
                }
            });
        }

        // Prepare the fields to update
        const updateData = {};

        if (Object.hasOwn(body, 'name')) {
            updateData.name = body.name.trim();
        }

        if (Object.hasOwn(body, 'isActive')) {
            updateData.isActive = body.isActive;
        }

        // Update the staff account
        const updatedUser = await prisma.user.update({
            where: {
                id: Number(userId)
            },
            data: updateData,
            select: {
                id: true,
                name: true,
                email: true,
                role: true,
                isActive: true,
                createdAt: true
            }
        });

        // Return the updated user
        return res.status(200).json({
            data: {
                user: updatedUser
            }
        });

    } catch (error) {
        // Handle cases where the user disappears before the update
        if (error.code === 'P2025') {
            return res.status(404).json({
                error: {
                    code: 'NOT_FOUND',
                    message: 'User not found.'
                }
            });
        }

        // Pass unexpected errors to Express error handling
        next(error);
    }
};


// Export user controller
module.exports = {
    createUser,
    getUsers,
    updateUser
};

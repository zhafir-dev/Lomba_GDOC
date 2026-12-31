// Import Prisma database connection
const prisma = require('../lib/prisma');

// GET /health
const getHealth = async (req, res) => {
    try {
        await prisma.$queryRaw`SELECT 1`;

        return res.status(200).json({
            data: {
                status: 'ok',
                database: 'up'
            }
        });
    } catch (error) {
        return res.status(503).json({
            error: {
                code: 'SERVICE_UNAVAILABLE',
                message: 'Database is unavailable.'
            }
        });
    }
};

module.exports = {
    getHealth
};

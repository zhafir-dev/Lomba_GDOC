//loads environmment variables from .env
require('dotenv/config');

//create a postgreSQL adapter
const { PrismaPg } = require('@prisma/adapter-pg');

//create access to database models (kayak prisma.user, prisma.item sama prisma.flock)
const { PrismaClient } = require('../../generated/prisma/client.mts')

const adapter = new PrismaPg({
    connectionString: process.env.DATABASE_URL
});

const prisma = new PrismaClient({
    adapter
});

module.exports = prisma;
// Load environment variables
require('dotenv/config');

// Import Express application
const app = require('./app');

// Get port from environment variables
const PORT = process.env.PORT || 3433;

// Start the server
app.listen(PORT, () => {
    console.log(`FarmStock backend running on port ${PORT}`);
});
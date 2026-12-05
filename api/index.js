// Entry point Vercel Serverless Function: seluruh Express app dari backend/
// dilayani di /api/*. Rewrite di vercel.json meneruskan semua /api/* ke sini.
const { app } = require('../backend/server');

module.exports = app;

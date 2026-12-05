const winston = require('winston');
const path = require('path');
const fs = require('fs');

// Di Vercel (serverless) filesystem read-only: log cukup ke console,
// dan otomatis tampil di dashboard Vercel → Logs.
const logToFile = !process.env.VERCEL && process.env.LOG_TO_FILE !== 'false';
const logDirectory = process.env.LOG_DIR || path.join(__dirname, 'logs');

if (logToFile) {
  fs.mkdirSync(logDirectory, {
    recursive: true
  });
}

const logger = winston.createLogger({
  level: process.env.LOG_LEVEL || (process.env.NODE_ENV === 'production' ? 'info' : 'debug'),

  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.errors({
      stack: true
    }),
    winston.format.json()
  ),

  transports: [
    new winston.transports.Console(),

    ...(logToFile
      ? [
        new winston.transports.File({
          filename: path.join(logDirectory, 'error.log'),
          level: 'error'
        }),

        new winston.transports.File({
          filename: path.join(logDirectory, 'combined.log')
        })
      ]
      : [])
  ]
});

module.exports = logger;

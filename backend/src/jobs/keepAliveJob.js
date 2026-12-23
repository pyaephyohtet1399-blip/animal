const cron = require('cron');
const https = require('https');

const logger = require('../utils/logger');

// Ping the deployed API every 14 minutes so a free-tier host (Render) does not
// sleep. Disabled in local development and whenever KEEP_ALIVE_URL is unset.
const EVERY_14_MINUTES = '*/14 * * * *';

const keepAliveJob = new cron.CronJob(EVERY_14_MINUTES, () => {
  const url = process.env.KEEP_ALIVE_URL;
  if (!url) return;
  https
    .get(url, (res) => {
      if (res.statusCode === 200) {
        logger.info('keep-alive request sent');
      } else {
        logger.warn('keep-alive request failed', { statusCode: res.statusCode });
      }
      res.resume();
    })
    .on('error', (error) => {
      logger.warn('keep-alive request error', { message: error.message });
    });
});

const keepAliveEnabled = () =>
  Boolean(process.env.KEEP_ALIVE_URL) &&
  process.env.KEEP_ALIVE_ENABLED !== 'false' &&
  process.env.NODE_ENV !== 'development';

const startKeepAliveJob = () => {
  if (!keepAliveEnabled()) {
    logger.info('keep-alive cron disabled');
    return null;
  }
  keepAliveJob.start();
  logger.info('keep-alive cron started (every 14 minutes)');
  return keepAliveJob;
};

const stopKeepAliveJob = () => {
  if (keepAliveJob.running) keepAliveJob.stop();
};

module.exports = { startKeepAliveJob, stopKeepAliveJob, keepAliveJob, EVERY_14_MINUTES };

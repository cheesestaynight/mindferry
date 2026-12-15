const { verifyTurnstileToken } = require('@librechat/api');
const logger = require('~/utils/logger');

/**
 * Server-side Turnstile check for registration. Inert until
 * TURNSTILE_SECRET_KEY is set in the server env (see
 * packages/api/src/auth/turnstile.ts); invite registrations still pass
 * through validateRegistration, but the captcha applies to them too once
 * enabled, since the widget is shown either way.
 */
async function verifyTurnstile(req, res, next) {
  try {
    const result = await verifyTurnstileToken({
      token: req.body?.turnstileToken,
      remoteIp: req.ip,
    });
    if (result.ok) {
      return next();
    }
    logger.warn('[auth] Turnstile verification rejected registration: ' + result.error);
    return res.status(400).json({
      code: 'CAPTCHA_FAILED',
      message: 'Captcha verification failed. Please try again.',
    });
  } catch (error) {
    logger.error('[auth] Turnstile verification error', error);
    return res.status(400).json({
      code: 'CAPTCHA_FAILED',
      message: 'Captcha verification failed. Please try again.',
    });
  }
}

module.exports = verifyTurnstile;

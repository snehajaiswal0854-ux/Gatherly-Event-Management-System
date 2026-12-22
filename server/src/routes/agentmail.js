import { Router } from 'express';
import express from 'express';
import rateLimit from 'express-rate-limit';
import { Webhook } from 'svix';
import { httpError } from '../utils/httpError.js';
import { handleAgentmailInboundMessage, isAgentmailConfigured } from '../services/agentmail/agentmailService.js';

const router = Router();
const seenEventIds = new Set();

const webhookLimit = rateLimit({
  windowMs: 60 * 1000,
  limit: 120,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many AgentMail webhook deliveries. Please wait and try again.' },
});

function rememberEventId(eventId) {
  if (!eventId) return false;
  if (seenEventIds.has(eventId)) return true;
  seenEventIds.add(eventId);
  if (seenEventIds.size > 1000) {
    const oldest = seenEventIds.values().next().value;
    seenEventIds.delete(oldest);
  }
  return false;
}

router.get('/status', (_req, res) => {
  res.json({ configured: isAgentmailConfigured() });
});

/**
 * AgentMail webhook. The raw body is required to verify the Svix signature.
 * Mounted before express.json() in app.js.
 */
router.post(
  '/webhook',
  webhookLimit,
  express.raw({ type: 'application/json', limit: '1mb' }),
  async (req, res, next) => {
    const secret = (process.env.AGENTMAIL_WEBHOOK_SECRET || '').trim();
    if (!secret) {
      return next(
        httpError(
          503,
          'AgentMail webhook is not configured. Set AGENTMAIL_WEBHOOK_SECRET in server/.env.',
          'AGENTMAIL_NOT_CONFIGURED',
          true
        )
      );
    }

    const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.from(req.body || '');
    let event;
    try {
      const webhook = new Webhook(secret);
      // svix v2 verify() only validates the signature; the parsed event comes from the raw body.
      webhook.verify(rawBody, {
        'svix-id': req.get('svix-id') || '',
        'svix-timestamp': req.get('svix-timestamp') || '',
        'svix-signature': req.get('svix-signature') || '',
      });
      event = JSON.parse(rawBody.toString('utf8'));
    } catch {
      return res.status(400).json({ error: 'Invalid AgentMail webhook signature.' });
    }

    if (rememberEventId(event?.event_id)) {
      return res.status(200).json({ received: true, duplicate: true });
    }

    res.status(200).json({ received: true });

    if (event?.event_type === 'message.received' && event.message) {
      void handleAgentmailInboundMessage(event.message).catch((error) => {
        console.error('AgentMail inbound handling failed:', { name: error.name, message: error.message });
      });
    }
    return undefined;
  }
);

export default router;
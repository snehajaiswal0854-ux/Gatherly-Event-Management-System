import { AgentMailClient } from 'agentmail';

const DEFAULT_INBOX_CLIENT_ID = 'gatherly-agent-inbox-v1';
const DEFAULT_REPLY_TEXT =
  'Thanks for your email. The Gatherly team received your message and will follow up soon.';

let cachedClient = null;
let cachedApiKey = null;

/**
 * Reads the AgentMail API key from the environment. Returns null when it is empty.
 */
export function getAgentmailApiKey() {
  const apiKey = (process.env.AGENTMAIL_API_KEY || '').trim();
  return apiKey || null;
}

export function isAgentmailConfigured() {
  return Boolean(getAgentmailApiKey());
}

/**
 * Creates (and caches) the AgentMail SDK client. Throws a clear error when the key is missing.
 */
export function getAgentmailClient() {
  const apiKey = getAgentmailApiKey();
  if (!apiKey) {
    const error = new Error('AgentMail is not configured. Set AGENTMAIL_API_KEY in server/.env.');
    error.code = 'AGENTMAIL_NOT_CONFIGURED';
    error.status = 503;
    throw error;
  }
  if (!cachedClient || cachedApiKey !== apiKey) {
    cachedClient = new AgentMailClient({ apiKey });
    cachedApiKey = apiKey;
  }
  return cachedClient;
}

/**
 * Creates the agent inbox. clientId makes retries idempotent so a retry returns the same inbox.
 */
export async function createAgentmailInbox({ username, displayName } = {}) {
  const client = getAgentmailClient();
  return client.inboxes.create({
    clientId: process.env.AGENTMAIL_INBOX_CLIENT_ID || DEFAULT_INBOX_CLIENT_ID,
    ...(username ? { username } : {}),
    ...(displayName ? { displayName } : {}),
  });
}

/**
 * Sends an email from an AgentMail inbox.
 */
export async function sendAgentmailMessage(inboxId, { to, subject, text, html } = {}) {
  if (!inboxId || !to || !text) {
    throw new Error('inboxId, to and text are required to send an AgentMail message.');
  }
  const client = getAgentmailClient();
  return client.inboxes.messages.send(inboxId, {
    to,
    subject: subject || 'Message from Gatherly',
    text,
    ...(html ? { html } : {}),
  });
}

const repliedMessageIds = new Set();

/**
 * Acts on an inbound AgentMail message received through the signed webhook:
 * loads the full message when the body was trimmed, then replies through the same inbox once.
 */
export async function handleAgentmailInboundMessage(inboundMessage) {
  const inboxId = inboundMessage?.inboxId || inboundMessage?.inbox_id;
  const messageId = inboundMessage?.messageId || inboundMessage?.message_id;
  if (!inboxId || !messageId) {
    throw new Error('Inbound AgentMail message is missing inboxId or messageId.');
  }
  if (repliedMessageIds.has(messageId)) {
    return { replied: false, duplicate: true, inboxId, messageId };
  }
  repliedMessageIds.add(messageId);
  if (repliedMessageIds.size > 1000) {
    const oldest = repliedMessageIds.values().next().value;
    repliedMessageIds.delete(oldest);
  }

  const client = getAgentmailClient();
  let message = inboundMessage;
  const hasBody = Boolean(message.text || message.extractedText || message.extracted_text);
  if (!hasBody) {
    message = await client.inboxes.messages.get(inboxId, messageId);
  }

  const sender =
    (message.from_ && message.from_[0]) ||
    (Array.isArray(message.from) ? message.from[0] : message.from) ||
    null;
  const subject = message.subject || 'your message';

  const reply = await client.inboxes.messages.reply(inboxId, messageId, {
    text: DEFAULT_REPLY_TEXT,
  });

  console.log(`AgentMail replied to ${sender || 'sender'} about "${subject}".`);
  return {
    replied: true,
    duplicate: false,
    inboxId,
    messageId,
    sender,
    subject,
    replyMessageId: reply?.messageId || reply?.message_id || null,
  };
}
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import {
  createAgentmailInbox,
  getAgentmailApiKey,
  sendAgentmailMessage,
} from '../services/agentmail/agentmailService.js';

const envPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../.env');
dotenv.config({ path: envPath });

async function main() {
  if (!getAgentmailApiKey()) {
    console.error('AGENTMAIL_API_KEY is not set. Add it to server/.env and run this script again.');
    process.exit(1);
  }

  const inbox = await createAgentmailInbox();
  const inboxId = inbox.inboxId || inbox.inbox_id;
  console.log(`AgentMail answered. Inbox ready: ${inboxId}`);

  const recipient = (process.argv[2] || process.env.AGENTMAIL_NOTIFY_EMAIL || inboxId || '').trim();
  if (!recipient) {
    console.error('No recipient found. Pass an email address or set AGENTMAIL_NOTIFY_EMAIL.');
    process.exit(1);
  }

  const result = await sendAgentmailMessage(inboxId, {
    to: recipient,
    subject: 'Gatherly AgentMail check',
    text: 'Hello from the Gatherly agent. This message was sent with the AgentMail SDK.',
  });

  console.log(`AgentMail answered. Message sent from ${inboxId} to ${recipient}.`);
  console.log(`Message ID: ${result?.messageId || result?.message_id || 'not returned'}`);
}

main().catch((error) => {
  console.error(`AgentMail request failed: ${error?.message || error}`);
  process.exit(1);
});
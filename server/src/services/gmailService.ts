import { google } from 'googleapis';
import { config } from '../config.js';

function getGmailClient() {
  if (
    !config.gmailClientId ||
    !config.gmailClientSecret ||
    !config.gmailRefreshToken
  ) {
    throw new Error(
      'Gmail API OAuth2 credentials are not configured. Set GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET, and GMAIL_REFRESH_TOKEN in .env.'
    );
  }

  const oauth2Client = new google.auth.OAuth2(
    config.gmailClientId,
    config.gmailClientSecret,
    config.gmailRedirectUri
  );

  oauth2Client.setCredentials({
    refresh_token: config.gmailRefreshToken,
  });

  return google.gmail({ version: 'v1', auth: oauth2Client });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function findOrCreateLabel(
  gmail: ReturnType<typeof google.gmail>,
  labelName: string
): Promise<string> {
  const listRes = await gmail.users.labels.list({ userId: 'me' });
  const labels = listRes.data.labels || [];

  const existing = labels.find(
    (label) => label.name?.toLowerCase() === labelName.toLowerCase()
  );

  if (existing?.id) {
    return existing.id;
  }

  const createRes = await gmail.users.labels.create({
    userId: 'me',
    requestBody: {
      name: labelName,
      labelListVisibility: 'labelShow',
      messageListVisibility: 'show',
    },
  });

  if (!createRes.data.id) {
    throw new Error(`Failed to create Gmail label "${labelName}".`);
  }

  return createRes.data.id;
}

async function findMessageByRfc822Id(
  gmail: ReturnType<typeof google.gmail>,
  messageId: string
): Promise<string> {
  const cleanId = messageId.trim().replace(/^<|>$/g, '');
  const query = `rfc822msgid:${cleanId}`;

  // Gmail may take a few seconds to index a newly sent SMTP message
  const maxAttempts = 6;
  const delayMs = 1500;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const searchRes = await gmail.users.messages.list({
      userId: 'me',
      q: query,
      maxResults: 1,
    });

    const foundId = searchRes.data.messages?.[0]?.id;
    if (foundId) {
      return foundId;
    }

    if (attempt < maxAttempts) {
      await sleep(delayMs);
    }
  }

  throw new Error(
    `Could not locate sent email in Gmail using Message-ID (${messageId}) after ${maxAttempts} attempts.`
  );
}

export async function sendRawEmailViaGmailApi(
  rawMime: Buffer
): Promise<{ gmailMessageId: string }> {
  const gmail = getGmailClient();
  const encoded = rawMime.toString('base64url');

  const res = await gmail.users.messages.send({
    userId: 'me',
    requestBody: {
      raw: encoded,
    },
  });

  if (!res.data.id) {
    throw new Error('Gmail API send succeeded, but did not return a message ID.');
  }

  return { gmailMessageId: res.data.id };
}

export async function applyLabelToGmailMessage(
  gmailMessageId: string
): Promise<{ gmailMessageId: string; labelId: string; labelName: string }> {
  const gmail = getGmailClient();
  const labelName = config.gmailLabelName;
  const labelId = await findOrCreateLabel(gmail, labelName);

  await gmail.users.messages.modify({
    userId: 'me',
    id: gmailMessageId,
    requestBody: {
      addLabelIds: [labelId],
    },
  });

  return {
    gmailMessageId,
    labelId,
    labelName,
  };
}

export async function applyJobApplicationLabel(
  messageId: string
): Promise<{ gmailMessageId: string; labelId: string; labelName: string }> {
  const gmail = getGmailClient();
  const labelName = config.gmailLabelName;

  const [gmailMessageId, labelId] = await Promise.all([
    findMessageByRfc822Id(gmail, messageId),
    findOrCreateLabel(gmail, labelName),
  ]);

  await gmail.users.messages.modify({
    userId: 'me',
    id: gmailMessageId,
    requestBody: {
      addLabelIds: [labelId],
    },
  });

  return {
    gmailMessageId,
    labelId,
    labelName,
  };
}

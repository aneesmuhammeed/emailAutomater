import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import cors from 'cors';
import express from 'express';
import { config } from './config.js';
import {
  getResumeStatus,
  sendApplicationEmail,
  validateEmailAddress,
} from './services/emailService.js';
import {
  applyJobApplicationLabel,
  applyLabelToGmailMessage,
} from './services/gmailService.js';
import { generateApplicationEmails } from './services/aiService.js';
import { searchJobPostings } from './services/jobSearchService.js';
import {
  addHistoryEntry,
  findDuplicateSent,
  getHistory,
} from './services/historyService.js';
import { EmailPayload, HistoryEntry, SendEmailResponse } from './types.js';

const app = express();

// Restore resume.pdf from RESUME_BASE64 on startup if file is missing (helpful for ephemeral cloud disks)
if (config.resumeBase64 && !fs.existsSync(config.resumePath)) {
  try {
    const cleanBase64 = config.resumeBase64.replace(/^data:application\/pdf;base64,/, '');
    const buffer = Buffer.from(cleanBase64, 'base64');
    if (buffer.subarray(0, 5).toString('ascii') === '%PDF-') {
      fs.mkdirSync(path.dirname(config.resumePath), { recursive: true });
      fs.writeFileSync(config.resumePath, buffer);
      console.log('Restored ./assets/resume.pdf from RESUME_BASE64.');
    }
  } catch (err) {
    console.error('Failed to restore resume from RESUME_BASE64:', err);
  }
}

app.use(cors());
app.use(express.json({ limit: '1mb' }));

function requireAccessKey(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
): void {
  if (!config.appAccessKey) {
    next();
    return;
  }
  const provided = req.header('x-access-key')?.trim() || '';
  if (provided !== config.appAccessKey) {
    res.status(401).json({ error: 'Unauthorized: invalid or missing access key.' });
    return;
  }
  next();
}

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    requiresAuth: Boolean(config.appAccessKey),
    gmailUserConfigured: Boolean(config.gmailUser && config.gmailAppPassword),
    oauthConfigured: Boolean(
      config.gmailClientId && config.gmailClientSecret && config.gmailRefreshToken
    ),
    geminiConfigured: Boolean(config.geminiApiKey),
    tavilyConfigured: Boolean(config.tavilyApiKey),
    labelName: config.gmailLabelName,
  });
});

app.post('/api/auth/verify', (req, res) => {
  if (!config.appAccessKey) {
    res.json({ ok: true });
    return;
  }
  const provided =
    (typeof req.body?.accessKey === 'string' ? req.body.accessKey.trim() : '') ||
    req.header('x-access-key')?.trim() ||
    '';
  if (provided !== config.appAccessKey) {
    res.status(401).json({ ok: false, error: 'Invalid access key.' });
    return;
  }
  res.json({ ok: true });
});

app.get('/api/resume-status', requireAccessKey, (_req, res) => {
  res.json(getResumeStatus());
});

app.post(
  '/api/resume',
  requireAccessKey,
  express.raw({ type: 'application/pdf', limit: '10mb' }),
  (req, res) => {
    const buffer = req.body;
    if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
      res.status(400).json({ error: 'Please upload a non-empty PDF file.' });
      return;
    }

    if (buffer.subarray(0, 5).toString('ascii') !== '%PDF-') {
      res.status(400).json({ error: 'Invalid file: uploaded file is not a valid PDF.' });
      return;
    }

    fs.mkdirSync(path.dirname(config.resumePath), { recursive: true });
    fs.writeFileSync(config.resumePath, buffer);
    res.json(getResumeStatus());
  }
);

app.get('/api/history', requireAccessKey, (_req, res) => {
  res.json({ history: getHistory() });
});

app.post('/api/auto-generate', requireAccessKey, async (req, res) => {
  const keywords = typeof req.body?.keywords === 'string' ? req.body.keywords.trim() : '';
  const limit = typeof req.body?.limit === 'number' ? req.body.limit : 5;

  if (!keywords) {
    res.status(400).json({ error: 'Please enter search keywords (e.g. "Python Backend Intern").' });
    return;
  }

  try {
    const { jobs, sourcesUsed } = await searchJobPostings(keywords, limit);
    if (jobs.length === 0) {
      res.json({
        emails: [],
        matchedCount: 0,
        sourcesUsed,
        message: 'No new job postings with direct contact emails matched your keywords.',
      });
      return;
    }

    const emails = await generateApplicationEmails(jobs);
    res.json({
      emails,
      matchedCount: jobs.length,
      sourcesUsed,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Auto-generation failed.';
    res.status(500).json({ error: message });
  }
});

app.post('/api/send', requireAccessKey, async (req, res) => {
  const { recipient, subject, body, allowDuplicate } = (req.body || {}) as Partial<EmailPayload>;

  if (
    typeof recipient !== 'string' ||
    typeof subject !== 'string' ||
    typeof body !== 'string'
  ) {
    res.status(400).json({
      success: false,
      status: 'Failed',
      labelApplied: false,
      error: 'Request must include string fields: recipient, subject, and body.',
    } satisfies SendEmailResponse);
    return;
  }

  if (!validateEmailAddress(recipient)) {
    res.status(400).json({
      success: false,
      status: 'Failed',
      labelApplied: false,
      error: `Invalid recipient email address: "${recipient}"`,
    } satisfies SendEmailResponse);
    return;
  }

  if (!subject.trim() || !body.trim()) {
    res.status(400).json({
      success: false,
      status: 'Failed',
      labelApplied: false,
      error: 'Subject and body cannot be empty.',
    } satisfies SendEmailResponse);
    return;
  }

  if (!allowDuplicate) {
    const duplicate = findDuplicateSent(recipient, subject);
    if (duplicate) {
      res.status(409).json({
        success: false,
        status: 'Failed',
        labelApplied: false,
        error: `Duplicate prevented: an email to "${recipient}" with this subject was already sent on ${new Date(
          duplicate.sentAt
        ).toLocaleString()}.`,
      } satisfies SendEmailResponse);
      return;
    }
  }

  let messageId: string;
  let sentGmailId: string | undefined;
  try {
    const sentResult = await sendApplicationEmail({ recipient, subject, body });
    messageId = sentResult.messageId;
    sentGmailId = sentResult.gmailMessageId;
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : 'Failed to send email.';
    const failedEntry: HistoryEntry = {
      id: crypto.randomUUID(),
      recipient: recipient.trim(),
      subject: subject.trim(),
      status: 'Failed',
      labelApplied: false,
      error: errorMessage,
      sentAt: new Date().toISOString(),
    };
    addHistoryEntry(failedEntry);

    res.status(500).json({
      success: false,
      status: 'Failed',
      labelApplied: false,
      error: errorMessage,
      entry: failedEntry,
    } satisfies SendEmailResponse);
    return;
  }

  try {
    const labelResult = sentGmailId
      ? await applyLabelToGmailMessage(sentGmailId)
      : await applyJobApplicationLabel(messageId);
    const labeledEntry: HistoryEntry = {
      id: crypto.randomUUID(),
      recipient: recipient.trim(),
      subject: subject.trim(),
      status: 'Label Applied',
      messageId,
      gmailMessageId: labelResult.gmailMessageId,
      labelApplied: true,
      labelName: labelResult.labelName,
      sentAt: new Date().toISOString(),
    };
    addHistoryEntry(labeledEntry);

    res.json({
      success: true,
      status: 'Label Applied',
      messageId,
      gmailMessageId: labelResult.gmailMessageId,
      labelApplied: true,
      labelName: labelResult.labelName,
      entry: labeledEntry,
    } satisfies SendEmailResponse);
  } catch (labelErr) {
    const labelError =
      labelErr instanceof Error ? labelErr.message : 'Failed to apply Gmail label.';
    const sentEntry: HistoryEntry = {
      id: crypto.randomUUID(),
      recipient: recipient.trim(),
      subject: subject.trim(),
      status: 'Sent',
      messageId,
      labelApplied: false,
      error: `Email sent, but labeling failed: ${labelError}`,
      sentAt: new Date().toISOString(),
    };
    addHistoryEntry(sentEntry);

    res.json({
      success: true,
      status: 'Sent',
      messageId,
      labelApplied: false,
      labelError,
      entry: sentEntry,
    } satisfies SendEmailResponse);
  }
});

// Serve built React app in production
if (fs.existsSync(config.clientDistPath)) {
  app.use(express.static(config.clientDistPath));
  app.get('*', (_req, res) => {
    res.sendFile(path.join(config.clientDistPath, 'index.html'));
  });
}

app.listen(config.port, () => {
  console.log(`Job Application Email Sender server listening on http://localhost:${config.port}`);
});

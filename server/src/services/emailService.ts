import fs from 'node:fs';
import nodemailer from 'nodemailer';
import { config } from '../config.js';
import { ResumeStatus } from '../types.js';
import { sendRawEmailViaGmailApi } from './gmailService.js';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SIGNATURE_PHONE = '+91 8078830836';

function appendPhoneToBody(body: string): string {
  const trimmed = body.trimEnd();
  if (trimmed.endsWith(SIGNATURE_PHONE)) {
    return trimmed;
  }
  return `${trimmed}\n\n${SIGNATURE_PHONE}`;
}

export function validateEmailAddress(email: string): boolean {
  return EMAIL_REGEX.test(email.trim());
}

export function getResumeStatus(): ResumeStatus {
  const exists = fs.existsSync(config.resumePath);
  let sizeBytes: number | undefined;
  if (exists) {
    sizeBytes = fs.statSync(config.resumePath).size;
  }
  return {
    exists,
    filename: 'resume.pdf',
    path: './assets/resume.pdf',
    sizeBytes,
  };
}

function isSmtpNetworkError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  const code = (err as Error & { code?: string }).code || '';
  const msg = err.message.toLowerCase();
  return (
    code === 'ETIMEDOUT' ||
    code === 'ECONNREFUSED' ||
    code === 'EHOSTUNREACH' ||
    code === 'ENETUNREACH' ||
    msg.includes('timeout') ||
    msg.includes('socket')
  );
}

async function sendViaGmailApiWithNodemailer(
  mailOptions: nodemailer.SendMailOptions
): Promise<{ messageId: string; gmailMessageId: string }> {
  const streamTransporter = nodemailer.createTransport({
    streamTransport: true,
    newline: 'unix',
    buffer: true,
  });

  const compiled = await streamTransporter.sendMail(mailOptions);
  const rawBuffer = compiled.message as Buffer;
  const { gmailMessageId } = await sendRawEmailViaGmailApi(rawBuffer);

  return {
    messageId: compiled.messageId || `<${gmailMessageId}@mail.gmail.com>`,
    gmailMessageId,
  };
}

export async function sendApplicationEmail(params: {
  recipient: string;
  subject: string;
  body: string;
}): Promise<{ messageId: string; gmailMessageId?: string }> {
  const { recipient, subject, body } = params;

  const hasOAuth = Boolean(
    config.gmailClientId && config.gmailClientSecret && config.gmailRefreshToken
  );
  const hasSmtp = Boolean(config.gmailUser && config.gmailAppPassword);

  if (!config.gmailUser || (!hasSmtp && !hasOAuth)) {
    throw new Error(
      'Gmail credentials are not configured. Set GMAIL_USER and either GMAIL_APP_PASSWORD or OAuth2 credentials in .env.'
    );
  }

  if (!validateEmailAddress(recipient)) {
    throw new Error(`Invalid recipient email address: "${recipient}"`);
  }

  if (!subject.trim()) {
    throw new Error('Email subject cannot be empty.');
  }

  if (!body.trim()) {
    throw new Error('Email body cannot be empty.');
  }

  if (!fs.existsSync(config.resumePath)) {
    throw new Error(
      'Resume file not found at ./assets/resume.pdf. Please place your PDF resume there before sending.'
    );
  }

  const mailOptions: nodemailer.SendMailOptions = {
    from: config.gmailUser,
    to: recipient.trim(),
    subject: subject.trim(),
    text: body,
    text: appendPhoneToBody(body),
    attachments: [
      {
        filename: 'resume.pdf',
        path: config.resumePath,
        contentType: 'application/pdf',
      },
    ],
  };

  if (config.gmailUseApiSend || !hasSmtp) {
    return sendViaGmailApiWithNodemailer(mailOptions);
  }

  const transporter = nodemailer.createTransport({
    host: 'smtp.gmail.com',
    port: 465,
    secure: true,
    connectionTimeout: 8000,
    greetingTimeout: 8000,
    socketTimeout: 15000,
    auth: {
      user: config.gmailUser,
      pass: config.gmailAppPassword,
    },
  });

  try {
    const info = await transporter.sendMail(mailOptions);
    if (!info.messageId) {
      throw new Error('Email was sent, but Nodemailer did not return a Message-ID.');
    }
    return { messageId: info.messageId };
  } catch (err) {
    if (hasOAuth && isSmtpNetworkError(err)) {
      console.warn('SMTP connection failed/timed out; falling back to Gmail API HTTPS send.');
      return sendViaGmailApiWithNodemailer(mailOptions);
    }
    throw err;
  }
}

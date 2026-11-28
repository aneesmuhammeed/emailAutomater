import fs from 'node:fs';
import nodemailer from 'nodemailer';
import { config } from '../config.js';
import { ResumeStatus } from '../types.js';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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

export async function sendApplicationEmail(params: {
  recipient: string;
  subject: string;
  body: string;
}): Promise<{ messageId: string }> {
  const { recipient, subject, body } = params;

  if (!config.gmailUser || !config.gmailAppPassword) {
    throw new Error(
      'Gmail SMTP credentials are not configured. Set GMAIL_USER and GMAIL_APP_PASSWORD in .env.'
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

  const transporter = nodemailer.createTransport({
    host: 'smtp.gmail.com',
    port: 465,
    secure: true,
    auth: {
      user: config.gmailUser,
      pass: config.gmailAppPassword,
    },
  });

  const info = await transporter.sendMail({
    from: config.gmailUser,
    to: recipient.trim(),
    subject: subject.trim(),
    text: body,
    attachments: [
      {
        filename: 'resume.pdf',
        path: config.resumePath,
        contentType: 'application/pdf',
      },
    ],
  });

  if (!info.messageId) {
    throw new Error('Email was sent, but Nodemailer did not return a Message-ID.');
  }

  return { messageId: info.messageId };
}

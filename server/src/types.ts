export type SendStatus = 'Pending' | 'Sending' | 'Sent' | 'Failed' | 'Label Applied';

export interface EmailPayload {
  recipient: string;
  subject: string;
  body: string;
  allowDuplicate?: boolean;
}

export interface HistoryEntry {
  id: string;
  recipient: string;
  subject: string;
  status: SendStatus;
  messageId?: string;
  gmailMessageId?: string;
  labelApplied: boolean;
  labelName?: string;
  error?: string;
  sentAt: string;
}

export interface SendEmailResponse {
  success: boolean;
  status: SendStatus;
  messageId?: string;
  gmailMessageId?: string;
  labelApplied: boolean;
  labelName?: string;
  labelError?: string;
  error?: string;
  entry?: HistoryEntry;
}

export interface ResumeStatus {
  exists: boolean;
  filename: string;
  path: string;
  sizeBytes?: number;
}

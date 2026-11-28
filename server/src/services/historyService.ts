import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';
import { HistoryEntry } from '../types.js';

function ensureHistoryFile(): void {
  const dir = path.dirname(config.historyPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  if (!fs.existsSync(config.historyPath)) {
    fs.writeFileSync(config.historyPath, '[]', 'utf-8');
  }
}

export function getHistory(): HistoryEntry[] {
  ensureHistoryFile();
  try {
    const raw = fs.readFileSync(config.historyPath, 'utf-8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function addHistoryEntry(entry: HistoryEntry): void {
  const history = getHistory();
  history.unshift(entry);
  // Keep the most recent 100 entries
  const trimmed = history.slice(0, 100);
  ensureHistoryFile();
  fs.writeFileSync(config.historyPath, JSON.stringify(trimmed, null, 2), 'utf-8');
}

export function findDuplicateSent(
  recipient: string,
  subject: string
): HistoryEntry | undefined {
  const normalizedRecipient = recipient.trim().toLowerCase();
  const normalizedSubject = subject.trim().toLowerCase();

  return getHistory().find(
    (item) =>
      (item.status === 'Sent' || item.status === 'Label Applied') &&
      item.recipient.trim().toLowerCase() === normalizedRecipient &&
      item.subject.trim().toLowerCase() === normalizedSubject
  );
}

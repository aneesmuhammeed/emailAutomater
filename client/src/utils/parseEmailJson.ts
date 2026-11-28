import { ParsedEmail } from '../types';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function stripCodeFences(input: string): string {
  return input
    .replace(/```(?:json)?\s*/gi, '')
    .replace(/```/g, '')
    .trim();
}

function extractRawObjects(cleaned: string): unknown[] {
  // Try standard JSON.parse first (handles single object or JSON array)
  try {
    const parsed = JSON.parse(cleaned);
    return Array.isArray(parsed) ? parsed : [parsed];
  } catch {
    // Fallback: parse multiple concatenated JSON objects like `{...}\n{...}`
    const results: unknown[] = [];
    let depth = 0;
    let inString = false;
    let escaped = false;
    let start = -1;

    for (let i = 0; i < cleaned.length; i++) {
      const ch = cleaned[i];

      if (escaped) {
        escaped = false;
        continue;
      }
      if (ch === '\\' && inString) {
        escaped = true;
        continue;
      }
      if (ch === '"') {
        inString = !inString;
        continue;
      }
      if (inString) continue;

      if (ch === '{') {
        if (depth === 0) start = i;
        depth++;
      } else if (ch === '}') {
        depth--;
        if (depth === 0 && start !== -1) {
          const slice = cleaned.slice(start, i + 1);
          results.push(JSON.parse(slice));
          start = -1;
        }
      }
    }

    if (results.length === 0) {
      throw new Error('Invalid JSON format. Expected a JSON object or an array of objects.');
    }

    return results;
  }
}

export function parseEmailJson(rawInput: string): {
  emails: ParsedEmail[];
  parseError?: string;
} {
  const cleaned = stripCodeFences(rawInput);
  if (!cleaned) {
    return { emails: [] };
  }

  let rawItems: unknown[];
  try {
    rawItems = extractRawObjects(cleaned);
  } catch (err) {
    return {
      emails: [],
      parseError: err instanceof Error ? err.message : 'Could not parse JSON.',
    };
  }

  const emails: ParsedEmail[] = rawItems.map((item, idx) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return {
        id: `email-${idx}-${Date.now()}`,
        recipient: '',
        subject: '',
        body: '',
        status: 'Pending',
        validationError: `Item #${idx + 1} is not a JSON object.`,
      };
    }

    const record = item as Record<string, unknown>;
    const recipient = typeof record.recipient === 'string' ? record.recipient.trim() : '';
    const subject = typeof record.subject === 'string' ? record.subject.trim() : '';
    const body = typeof record.body === 'string' ? record.body : '';

    let validationError: string | undefined;
    if (!recipient) {
      validationError = 'Missing "recipient" field.';
    } else if (!EMAIL_REGEX.test(recipient)) {
      validationError = `Invalid recipient email: "${recipient}"`;
    } else if (!subject) {
      validationError = 'Missing "subject" field.';
    } else if (!body.trim()) {
      validationError = 'Missing "body" field.';
    }

    return {
      id: `email-${idx}-${Date.now()}`,
      recipient,
      subject,
      body,
      status: 'Pending',
      validationError,
    };
  });

  return { emails };
}

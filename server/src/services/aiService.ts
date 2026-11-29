import fs from 'node:fs';
import { config } from '../config.js';
import { DiscoveredJob } from './jobSearchService.js';

export interface GeneratedEmail {
  recipient: string;
  subject: string;
  body: string;
}

export async function generateApplicationEmails(
  jobs: DiscoveredJob[]
): Promise<GeneratedEmail[]> {
  if (!config.geminiApiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured. Get a free key at https://aistudio.google.com/ and add it to .env.'
    );
  }

  if (!fs.existsSync(config.resumePath)) {
    throw new Error(
      'Resume file not found at ./assets/resume.pdf. Please upload or add your resume first.'
    );
  }

  if (jobs.length === 0) {
    return [];
  }

  const resumeBase64 = fs.readFileSync(config.resumePath).toString('base64');

  const prompt = `You are helping a candidate apply for jobs based on their attached PDF resume.
For each job posting below, write a concise, tailored, professional job application email.

Rules:
- Return ONLY a JSON array of objects, each with exact keys: "recipient", "subject", "body".
- Keep "recipient" EXACTLY as provided for each job.
- Make "subject" specific to the role/company (e.g., "Application – <Role> | <Candidate Name>").
- Keep "body" crisp (120-180 words), referencing relevant skills/projects from the attached resume that match the job posting.
- Mention that the resume is attached. NEVER include any Google Drive or external resume link.

Job postings:
${JSON.stringify(
  jobs.map((j, idx) => ({
    index: idx + 1,
    recipient: j.recipient,
    posting: j.snippet,
  })),
  null,
  2
)}`;

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(
    config.geminiApiKey
  )}`;

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [
        {
          parts: [
            {
              inline_data: {
                mime_type: 'application/pdf',
                data: resumeBase64,
              },
            },
            { text: prompt },
          ],
        },
      ],
      generationConfig: {
        responseMimeType: 'application/json',
        temperature: 0.4,
      },
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Gemini API error (${res.status}): ${errText.slice(0, 300)}`);
  }

  const data = (await res.json()) as {
    candidates?: Array<{
      content?: { parts?: Array<{ text?: string }> };
    }>;
  };

  const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text || '';
  if (!rawText) {
    throw new Error('Gemini API returned an empty response.');
  }

  const parsed = JSON.parse(rawText);
  if (!Array.isArray(parsed)) {
    throw new Error('Gemini API did not return a JSON array.');
  }

  return parsed
    .filter(
      (item): item is GeneratedEmail =>
        Boolean(item) &&
        typeof item.recipient === 'string' &&
        typeof item.subject === 'string' &&
        typeof item.body === 'string'
    )
    .map((item) => ({
      recipient: item.recipient.trim(),
      subject: item.subject.trim(),
      body: item.body.trim(),
    }));
}

import { config } from '../config.js';
import { getHistory } from './historyService.js';

export interface DiscoveredJob {
  recipient: string;
  snippet: string;
  source: 'HackerNews Who is Hiring' | 'Tavily Web Search';
  url?: string;
}

const EMAIL_EXTRACT_REGEX = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
const IGNORED_EMAIL_PREFIXES = ['noreply', 'no-reply', 'donotreply', 'mailer-daemon', 'example'];
const IGNORED_DOMAINS = ['example.com', 'test.com', 'sentry.io', 'wixpress.com'];

function stripHtml(html: string): string {
  return html
    .replace(/<a [^>]*href="([^"]+)"[^>]*>.*?<\/a>/gi, ' $1 ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractValidEmail(text: string): string | null {
  const matches = text.match(EMAIL_EXTRACT_REGEX);
  if (!matches) return null;

  for (const raw of matches) {
    const email = raw.toLowerCase().trim();
    const [local, domain] = email.split('@');
    if (!local || !domain) continue;
    if (IGNORED_EMAIL_PREFIXES.some((p) => local.includes(p))) continue;
    if (IGNORED_DOMAINS.includes(domain)) continue;
    if (domain.endsWith('.png') || domain.endsWith('.jpg') || domain.endsWith('.svg')) continue;
    return email;
  }
  return null;
}

function matchesKeywords(text: string, keywordTokens: string[]): boolean {
  if (keywordTokens.length === 0) return true;
  const lower = text.toLowerCase();
  return keywordTokens.some((token) => lower.includes(token));
}

async function searchHackerNewsJobs(
  keywordTokens: string[],
  limit: number,
  alreadySentEmails: Set<string>
): Promise<DiscoveredJob[]> {
  const storyRes = await fetch(
    'https://hn.algolia.com/api/v1/search_by_date?tags=story,author_whoishiring&hitsPerPage=2'
  );
  if (!storyRes.ok) {
    throw new Error(`Hacker News search failed (${storyRes.status})`);
  }

  const storyData = (await storyRes.json()) as {
    hits?: Array<{ objectID?: string; title?: string }>;
  };

  const hiringStory = storyData.hits?.find((h) =>
    h.title?.toLowerCase().includes('who is hiring')
  );
  if (!hiringStory?.objectID) {
    return [];
  }

  const itemRes = await fetch(`https://hn.algolia.com/api/v1/items/${hiringStory.objectID}`);
  if (!itemRes.ok) {
    return [];
  }

  const itemData = (await itemRes.json()) as {
    children?: Array<{ id?: number; text?: string }>;
  };

  const jobs: DiscoveredJob[] = [];
  const seenEmails = new Set<string>();

  for (const comment of itemData.children || []) {
    if (jobs.length >= limit) break;
    if (!comment.text) continue;

    const cleanText = stripHtml(comment.text);
    if (!matchesKeywords(cleanText, keywordTokens)) continue;

    const email = extractValidEmail(cleanText);
    if (!email || seenEmails.has(email) || alreadySentEmails.has(email)) continue;

    seenEmails.add(email);
    jobs.push({
      recipient: email,
      snippet: cleanText.slice(0, 700),
      source: 'HackerNews Who is Hiring',
      url: comment.id ? `https://news.ycombinator.com/item?id=${comment.id}` : undefined,
    });
  }

  return jobs;
}

async function searchTavilyJobs(
  keywords: string,
  limit: number,
  alreadySentEmails: Set<string>,
  seenEmails: Set<string>
): Promise<DiscoveredJob[]> {
  if (!config.tavilyApiKey) return [];

  const query = `${keywords} ("hiring@" OR "careers@" OR "jobs@")`;
  const res = await fetch('https://api.tavily.com/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      api_key: config.tavilyApiKey,
      query,
      search_depth: 'basic',
      max_results: Math.min(limit * 2, 15),
    }),
  });

  if (!res.ok) {
    return [];
  }

  const data = (await res.json()) as {
    results?: Array<{ title?: string; url?: string; content?: string }>;
  };

  const jobs: DiscoveredJob[] = [];
  for (const item of data.results || []) {
    if (jobs.length >= limit) break;
    const text = `${item.title || ''} — ${item.content || ''}`;
    const email = extractValidEmail(text);
    if (!email || seenEmails.has(email) || alreadySentEmails.has(email)) continue;

    seenEmails.add(email);
    jobs.push({
      recipient: email,
      snippet: text.slice(0, 700),
      source: 'Tavily Web Search',
      url: item.url,
    });
  }

  return jobs;
}

export async function searchJobPostings(
  keywords: string,
  limit = 5
): Promise<{ jobs: DiscoveredJob[]; sourcesUsed: string[] }> {
  const safeLimit = Math.max(1, Math.min(limit, 10));
  const keywordTokens = keywords
    .split(/[,|\s]+/)
    .map((k) => k.trim().toLowerCase())
    .filter((k) => k.length >= 2);

  const alreadySentEmails = new Set(
    getHistory()
      .filter((h) => h.status === 'Sent' || h.status === 'Label Applied')
      .map((h) => h.recipient.trim().toLowerCase())
  );

  const sourcesUsed: string[] = ['HackerNews Who is Hiring'];
  const hnJobs = await searchHackerNewsJobs(keywordTokens, safeLimit, alreadySentEmails);

  const seenEmails = new Set(hnJobs.map((j) => j.recipient));
  let tavilyJobs: DiscoveredJob[] = [];

  if (config.tavilyApiKey && hnJobs.length < safeLimit) {
    sourcesUsed.push('Tavily Web Search');
    tavilyJobs = await searchTavilyJobs(
      keywords,
      safeLimit - hnJobs.length,
      alreadySentEmails,
      seenEmails
    );
  }

  return {
    jobs: [...hnJobs, ...tavilyJobs],
    sourcesUsed,
  };
}

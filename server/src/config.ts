import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Root project directory (two levels up from server/src or server/dist)
export const ROOT_DIR = path.resolve(__dirname, '../..');

dotenv.config({ path: path.join(ROOT_DIR, '.env') });

export const config = {
  port: Number(process.env.PORT) || 3001,
  gmailUser: process.env.GMAIL_USER?.trim() || '',
  gmailAppPassword: process.env.GMAIL_APP_PASSWORD?.trim() || '',
  gmailClientId: process.env.GMAIL_CLIENT_ID?.trim() || '',
  gmailClientSecret: process.env.GMAIL_CLIENT_SECRET?.trim() || '',
  gmailRedirectUri: process.env.GMAIL_REDIRECT_URI?.trim() || 'http://localhost:3001/oauth2callback',
  gmailRefreshToken: process.env.GMAIL_REFRESH_TOKEN?.trim() || '',
  gmailLabelName: process.env.GMAIL_LABEL_NAME?.trim() || 'Job Applications',
  gmailUseApiSend: process.env.GMAIL_USE_API_SEND?.trim().toLowerCase() === 'true',
  geminiApiKey: process.env.GEMINI_API_KEY?.trim() || '',
  tavilyApiKey: process.env.TAVILY_API_KEY?.trim() || '',
  appAccessKey: process.env.APP_ACCESS_KEY?.trim() || '',
  resumeBase64: process.env.RESUME_BASE64?.trim() || '',
  resumePath: path.join(ROOT_DIR, 'assets', 'resume.pdf'),
  historyPath: path.join(ROOT_DIR, 'data', 'history.json'),
  clientDistPath: path.join(ROOT_DIR, 'client', 'dist'),
};

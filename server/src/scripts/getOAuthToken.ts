import http from 'node:http';
import { URL } from 'node:url';
import { google } from 'googleapis';
import { config } from '../config.js';

const SCOPES = ['https://www.googleapis.com/auth/gmail.modify'];

async function main() {
  if (!config.gmailClientId || !config.gmailClientSecret) {
    console.error(
      'Error: Please set GMAIL_CLIENT_ID and GMAIL_CLIENT_SECRET in your .env file first.'
    );
    process.exit(1);
  }

  const oauth2Client = new google.auth.OAuth2(
    config.gmailClientId,
    config.gmailClientSecret,
    config.gmailRedirectUri
  );

  const authUrl = oauth2Client.generateAuthUrl({
    access_type: 'offline',
    prompt: 'consent',
    scope: SCOPES,
  });

  const redirectUrl = new URL(config.gmailRedirectUri);
  const port = Number(redirectUrl.port) || 3001;
  const callbackPath = redirectUrl.pathname || '/oauth2callback';

  const server = http.createServer(async (req, res) => {
    if (!req.url) return;

    const reqUrl = new URL(req.url, `http://localhost:${port}`);
    if (reqUrl.pathname !== callbackPath) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }

    const code = reqUrl.searchParams.get('code');
    const error = reqUrl.searchParams.get('error');

    if (error) {
      res.writeHead(400, { 'Content-Type': 'text/html' });
      res.end(`<h1>Authorization failed</h1><p>${error}</p>`);
      console.error('OAuth2 error:', error);
      server.close();
      process.exit(1);
    }

    if (!code) {
      res.writeHead(400, { 'Content-Type': 'text/html' });
      res.end('<h1>Missing authorization code</h1>');
      return;
    }

    try {
      const { tokens } = await oauth2Client.getToken(code);
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end(
        '<h1>Authorization successful!</h1><p>You can close this window and check your terminal for the refresh token.</p>'
      );

      console.log('\n=== Gmail OAuth2 Refresh Token ===');
      if (tokens.refresh_token) {
        console.log(`\nAdd this to your .env file:\n\nGMAIL_REFRESH_TOKEN=${tokens.refresh_token}\n`);
      } else {
        console.log(
          '\nNo refresh_token returned. Revoke app access in your Google Account permissions and run this script again.'
        );
      }
      server.close();
      process.exit(0);
    } catch (err) {
      console.error('Failed to exchange code for tokens:', err);
      res.writeHead(500, { 'Content-Type': 'text/html' });
      res.end('<h1>Token exchange failed</h1><p>Check your terminal for details.</p>');
      server.close();
      process.exit(1);
    }
  });

  server.listen(port, () => {
    console.log('\n1. Open this URL in your browser to authorize Gmail access:\n');
    console.log(authUrl);
    console.log(`\n2. Waiting for OAuth2 callback on ${config.gmailRedirectUri} ...\n`);
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

# Job Application Email Sender

A minimal full-stack web application built with **Node.js, Express, TypeScript, Nodemailer, Gmail API (OAuth2), and React** to send individual job application emails from ChatGPT-generated JSON, automatically attach `./assets/resume.pdf`, and label sent emails in Gmail under `Job Applications`.

---

## Features

- **ChatGPT JSON Parser**: Paste a single JSON object, a JSON array, or multiple JSON objects (even wrapped in markdown code fences).
- **Email Preview**: Inspect recipient, subject, body, and resume attachment status before sending.
- **Individual Sending with Resume**: Sends each email individually via Gmail SMTP (`smtp.gmail.com:465` TLS) with `./assets/resume.pdf` attached (no Google Drive links).
- **Automatic Gmail Labeling**: Uses the Gmail API with OAuth2 (`gmail.modify` scope) to locate each sent email by its `Message-ID` and apply the `Job Applications` label (creating the label automatically if it does not exist).
- **Clear Status Tracking**: Displays `Pending`, `Sending`, `Sent`, `Failed`, and `Label Applied` states.
- **Duplicate Send Prevention & History**: Validates recipients, blocks accidental duplicate sends to the same recipient + subject, and stores a local history in `./data/history.json`.

---

## Project Structure

```text
nodemailerauto/
├── assets/
│   └── resume.pdf          # Place your resume PDF here
├── data/
│   └── history.json        # Auto-generated local send history
├── server/                 # Express + TypeScript backend
│   └── src/
│       ├── index.ts
│       ├── config.ts
│       ├── services/
│       │   ├── emailService.ts
│       │   ├── gmailService.ts
│       │   └── historyService.ts
│       └── scripts/
│           └── getOAuthToken.ts
├── client/                 # Vite + React + TypeScript frontend
│   └── src/
│       ├── App.tsx
│       └── utils/parseEmailJson.ts
├── .env.example
└── package.json
```

---

## Setup Instructions

### 1. Install dependencies

```bash
npm run install:all
```

### 2. Add your resume

Place your PDF resume at:

```text
./assets/resume.pdf
```

### 3. Configure `.env`

Copy `.env.example` to `.env`:

```bash
cp .env.example .env
```

Fill in the following values in `.env`:

#### A. Gmail SMTP (App Password)
1. Enable **2-Step Verification** on your Google Account.
2. Go to [Google App Passwords](https://myaccount.google.com/apppasswords).
3. Create an App Password for "Mail" and copy the 16-character password into `GMAIL_APP_PASSWORD`.
4. Set `GMAIL_USER` to your Gmail address.

#### B. Gmail API OAuth2 (for `Job Applications` labeling)
1. Open the [Google Cloud Console](https://console.cloud.google.com/).
2. Create or select a project, then go to **APIs & Services → Library** and enable the **Gmail API**.
3. Go to **APIs & Services → OAuth consent screen**:
   - Choose **External** (or Internal for Workspace).
   - Add the scope `https://www.googleapis.com/auth/gmail.modify`.
   - Under **Test users**, add your `GMAIL_USER` email address.
4. Go to **APIs & Services → Credentials → Create Credentials → OAuth client ID**:
   - Application type: **Web application**.
   - Authorized redirect URI: `http://localhost:3001/oauth2callback`.
5. Copy the **Client ID** and **Client Secret** into `.env` (`GMAIL_CLIENT_ID` and `GMAIL_CLIENT_SECRET`).
6. Run the included helper script to generate your `GMAIL_REFRESH_TOKEN`:

```bash
npm run auth
```

7. Open the printed URL in your browser, sign in with your Gmail account, and grant permission. The terminal will print your `GMAIL_REFRESH_TOKEN` — paste it into `.env`.

---

## Running the App

### Development mode (backend + frontend with hot reload)

```bash
npm run dev
```

- Frontend: `http://localhost:5173`
- Backend: `http://localhost:3001`

### Production build & start

```bash
npm run build
npm start
```

The Express server will serve the built React UI at `http://localhost:3001`.

---

## Example ChatGPT JSON Input

Single email:

```json
{
  "recipient": "careers@example.com",
  "subject": "Application – Software Engineer Intern",
  "body": "Hi Hiring Team,\n\nI am interested in your opening..."
}
```

Multiple emails:

```json
[
  {
    "recipient": "careers@company-a.com",
    "subject": "Application – Software Engineer Intern",
    "body": "Hi Company A Team,\n\nI would love to apply..."
  },
  {
    "recipient": "jobs@company-b.com",
    "subject": "Application – Backend Intern",
    "body": "Hi Company B Team,\n\nPlease find my resume attached..."
  }
]
```

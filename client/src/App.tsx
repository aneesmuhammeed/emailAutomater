import { ChangeEvent, FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import {
  HistoryEntry,
  ParsedEmail,
  ResumeStatus,
  SendEmailResponse,
  SendStatus,
} from './types';
import { parseEmailJson } from './utils/parseEmailJson';

const SAMPLE_PLACEHOLDER = `{
  "recipient": "careers@example.com",
  "subject": "Application – Software Engineer Intern",
  "body": "Hi Hiring Team,\\n\\nI am interested in your opening..."
}`;

function getStatusBadgeClass(status: SendStatus): string {
  switch (status) {
    case 'Pending':
      return 'badge badge-pending';
    case 'Sending':
      return 'badge badge-sending';
    case 'Sent':
      return 'badge badge-sent';
    case 'Label Applied':
      return 'badge badge-label';
    case 'Failed':
      return 'badge badge-failed';
  }
}

function formatBytes(bytes?: number): string {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

const ACCESS_KEY_STORAGE = 'job_email_sender_access_key';

export function App() {
  const [requiresAuth, setRequiresAuth] = useState<boolean | null>(null);
  const [accessKey, setAccessKey] = useState<string>(
    () => sessionStorage.getItem(ACCESS_KEY_STORAGE) || ''
  );
  const [accessKeyInput, setAccessKeyInput] = useState('');
  const [authError, setAuthError] = useState<string | undefined>();
  const [isUnlocked, setIsUnlocked] = useState(false);

  const [rawJson, setRawJson] = useState('');
  const [parseError, setParseError] = useState<string | undefined>();
  const [emails, setEmails] = useState<ParsedEmail[]>([]);
  const [resumeStatus, setResumeStatus] = useState<ResumeStatus | null>(null);
  const [isUploadingResume, setIsUploadingResume] = useState(false);
  const [resumeUploadError, setResumeUploadError] = useState<string | undefined>();
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [isSendingBatch, setIsSendingBatch] = useState(false);
  const [batchDelaySec, setBatchDelaySec] = useState(2);
  const [searchKeywords, setSearchKeywords] = useState('Python, Backend, Intern, SDE');
  const [searchLimit, setSearchLimit] = useState(5);
  const [isAutoGenerating, setIsAutoGenerating] = useState(false);
  const [autoGenStatus, setAutoGenStatus] = useState<string | undefined>();
  const [autoGenError, setAutoGenError] = useState<string | undefined>();
  const [geminiConfigured, setGeminiConfigured] = useState<boolean>(true);
  const stopBatchRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const getAuthHeaders = useCallback(
    (extra?: Record<string, string>): Record<string, string> => {
      const headers: Record<string, string> = { ...(extra || {}) };
      if (accessKey) {
        headers['x-access-key'] = accessKey;
      }
      return headers;
    },
    [accessKey]
  );

  const loadStatusAndHistory = useCallback(async () => {
    try {
      const [resumeRes, historyRes] = await Promise.all([
        fetch('/api/resume-status', { headers: getAuthHeaders() }),
        fetch('/api/history', { headers: getAuthHeaders() }),
      ]);
      if (resumeRes.status === 401 || historyRes.status === 401) {
        sessionStorage.removeItem(ACCESS_KEY_STORAGE);
        setAccessKey('');
        setIsUnlocked(false);
        return;
      }
      if (resumeRes.ok) {
        setResumeStatus(await resumeRes.json());
      }
      if (historyRes.ok) {
        const data = await historyRes.json();
        setHistory(Array.isArray(data.history) ? data.history : []);
      }
    } catch {
      // Backend may not be running yet
    }
  }, [getAuthHeaders]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch('/api/health');
        if (!res.ok) throw new Error('Health check failed');
        const data = await res.json();
        if (!active) return;
        const needsAuth = Boolean(data.requiresAuth);
        setGeminiConfigured(Boolean(data.geminiConfigured));
        setRequiresAuth(needsAuth);
        if (!needsAuth) {
          setIsUnlocked(true);
        } else if (accessKey) {
          const verifyRes = await fetch('/api/auth/verify', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ accessKey }),
          });
          if (!active) return;
          if (verifyRes.ok) {
            setIsUnlocked(true);
          } else {
            sessionStorage.removeItem(ACCESS_KEY_STORAGE);
            setAccessKey('');
            setIsUnlocked(false);
          }
        }
      } catch {
        if (active) {
          setRequiresAuth(false);
          setIsUnlocked(true);
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [accessKey]);

  useEffect(() => {
    if (isUnlocked) {
      loadStatusAndHistory();
    }
  }, [isUnlocked, loadStatusAndHistory]);

  const handleUnlock = async (e: FormEvent) => {
    e.preventDefault();
    setAuthError(undefined);
    const trimmed = accessKeyInput.trim();
    if (!trimmed) {
      setAuthError('Please enter your access key.');
      return;
    }
    try {
      const res = await fetch('/api/auth/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accessKey: trimmed }),
      });
      if (!res.ok) {
        setAuthError('Invalid access key.');
        return;
      }
      sessionStorage.setItem(ACCESS_KEY_STORAGE, trimmed);
      setAccessKey(trimmed);
      setAccessKeyInput('');
      setIsUnlocked(true);
    } catch {
      setAuthError('Could not reach server.');
    }
  };

  const handleResumeUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (file.type && file.type !== 'application/pdf') {
      setResumeUploadError('Please select a PDF file.');
      return;
    }

    setResumeUploadError(undefined);
    setIsUploadingResume(true);
    try {
      const res = await fetch('/api/resume', {
        method: 'POST',
        headers: getAuthHeaders({ 'Content-Type': 'application/pdf' }),
        body: file,
      });
      if (res.status === 401) {
        setIsUnlocked(false);
        return;
      }
      const data = await res.json();
      if (!res.ok) {
        setResumeUploadError(data.error || 'Failed to upload resume.');
        return;
      }
      setResumeStatus(data as ResumeStatus);
    } catch (err) {
      setResumeUploadError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setIsUploadingResume(false);
    }
  };

  const handleJsonChange = (value: string) => {
    setRawJson(value);
    if (!value.trim()) {
      setEmails([]);
      setParseError(undefined);
      return;
    }
    const result = parseEmailJson(value);
    if (!result.parseError) {
      setEmails(result.emails);
      setParseError(undefined);
    }
  };

  const handleParseClick = () => {
    const result = parseEmailJson(rawJson);
    setEmails(result.emails);
    setParseError(result.parseError);
  };

  const handleAutoGenerate = async (e: FormEvent) => {
    e.preventDefault();
    setAutoGenError(undefined);
    setAutoGenStatus(undefined);

    const trimmed = searchKeywords.trim();
    if (!trimmed) {
      setAutoGenError('Please enter at least one keyword (e.g. Python, Backend, Intern).');
      return;
    }

    setIsAutoGenerating(true);
    try {
      const res = await fetch('/api/auto-generate', {
        method: 'POST',
        headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ keywords: trimmed, limit: searchLimit }),
      });

      if (res.status === 401) {
        sessionStorage.removeItem(ACCESS_KEY_STORAGE);
        setAccessKey('');
        setIsUnlocked(false);
        return;
      }

      const data = await res.json();
      if (!res.ok) {
        setAutoGenError(data.error || 'Failed to auto-generate emails.');
        return;
      }

      const generated = Array.isArray(data.emails) ? data.emails : [];
      if (generated.length === 0) {
        setAutoGenStatus(
          data.message || 'No new matching jobs with direct contact emails were found.'
        );
        return;
      }

      const formattedJson = JSON.stringify(generated, null, 2);
      setRawJson(formattedJson);
      const parsed = parseEmailJson(formattedJson);
      setEmails(parsed.emails);
      setParseError(parsed.parseError);

      const sourcesText = Array.isArray(data.sourcesUsed) ? data.sourcesUsed.join(' + ') : '';
      setAutoGenStatus(
        `Generated ${generated.length} tailored email(s) from ${sourcesText}. Review below and click Send All.`
      );
    } catch (err) {
      setAutoGenError(err instanceof Error ? err.message : 'Auto-generation failed.');
    } finally {
      setIsAutoGenerating(false);
    }
  };

  const handleClear = () => {
    setRawJson('');
    setEmails([]);
    setParseError(undefined);
  };

  const updateEmailState = (id: string, patch: Partial<ParsedEmail>) => {
    setEmails((prev) => prev.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  };

  const sendSingleEmail = async (email: ParsedEmail) => {
    if (email.validationError) return;

    updateEmailState(email.id, {
      status: 'Sending',
      error: undefined,
      labelError: undefined,
    });

    try {
      const res = await fetch('/api/send', {
        method: 'POST',
        headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          recipient: email.recipient,
          subject: email.subject,
          body: email.body,
          allowDuplicate: Boolean(email.allowDuplicate),
        }),
      });

      if (res.status === 401) {
        sessionStorage.removeItem(ACCESS_KEY_STORAGE);
        setAccessKey('');
        setIsUnlocked(false);
        return;
      }

      const data = (await res.json()) as SendEmailResponse;

      if (!res.ok || !data.success) {
        updateEmailState(email.id, {
          status: 'Failed',
          error: data.error || 'Failed to send email.',
        });
      } else {
        updateEmailState(email.id, {
          status: data.status,
          messageId: data.messageId,
          labelName: data.labelName,
          labelError: data.labelError,
        });
      }

      if (data.entry) {
        setHistory((prev) => [data.entry!, ...prev].slice(0, 100));
      } else {
        loadStatusAndHistory();
      }
    } catch (err) {
      updateEmailState(email.id, {
        status: 'Failed',
        error: err instanceof Error ? err.message : 'Network error while sending.',
      });
    }
  };

  const handleRemoveEmail = (id: string) => {
    setEmails((prev) => prev.filter((item) => item.id !== id));
  };

  const handleStopBatch = () => {
    stopBatchRef.current = true;
  };

  const handleSendAll = async () => {
    const pending = emails.filter(
      (e) => (e.status === 'Pending' || e.status === 'Failed') && !e.validationError
    );
    if (pending.length === 0) return;

    stopBatchRef.current = false;
    setIsSendingBatch(true);

    for (let i = 0; i < pending.length; i++) {
      if (stopBatchRef.current) break;
      await sendSingleEmail(pending[i]);
      if (
        i < pending.length - 1 &&
        batchDelaySec > 0 &&
        !stopBatchRef.current
      ) {
        await new Promise((resolve) => setTimeout(resolve, batchDelaySec * 1000));
      }
    }

    setIsSendingBatch(false);
    stopBatchRef.current = false;
  };

  const isDuplicateInHistory = (recipient: string, subject: string): boolean => {
    const r = recipient.trim().toLowerCase();
    const s = subject.trim().toLowerCase();
    return history.some(
      (h) =>
        (h.status === 'Sent' || h.status === 'Label Applied') &&
        h.recipient.trim().toLowerCase() === r &&
        h.subject.trim().toLowerCase() === s
    );
  };

  const sendableCount = emails.filter(
    (e) => (e.status === 'Pending' || e.status === 'Failed') && !e.validationError
  ).length;

  if (requiresAuth === null) {
    return (
      <div className="container">
        <div className="card">Checking server status...</div>
      </div>
    );
  }

  if (requiresAuth && !isUnlocked) {
    return (
      <div className="container">
        <div className="card auth-card">
          <h1 style={{ marginTop: 0, fontSize: '1.25rem' }}>Job Application Email Sender</h1>
          <p style={{ color: '#6b7280', fontSize: '0.9rem' }}>
            Enter your <code>APP_ACCESS_KEY</code> to continue.
          </p>
          <form onSubmit={handleUnlock} className="auth-form">
            <input
              type="password"
              value={accessKeyInput}
              onChange={(e) => setAccessKeyInput(e.target.value)}
              placeholder="Access key"
              autoFocus
            />
            <button type="submit" className="btn-primary">
              Unlock
            </button>
          </form>
          {authError && <div className="alert alert-error">{authError}</div>}
        </div>
      </div>
    );
  }

  return (
    <div className="container">
      <header className="header">
        <div>
          <h1>Job Application Email Sender</h1>
          <p>Paste ChatGPT JSON, preview, and send individually with resume PDF &amp; Gmail labeling.</p>
        </div>

        <div className="batch-controls">
          {resumeStatus ? (
            resumeStatus.exists ? (
              <span className="badge badge-label" title={resumeStatus.path}>
                Resume Ready: {resumeStatus.filename} ({formatBytes(resumeStatus.sizeBytes)})
              </span>
            ) : (
              <span className="badge badge-failed" title={resumeStatus.path}>
                Missing: {resumeStatus.path}
              </span>
            )
          ) : (
            <span className="badge badge-pending">Checking resume...</span>
          )}
          <input
            ref={fileInputRef}
            type="file"
            accept="application/pdf,.pdf"
            style={{ display: 'none' }}
            onChange={handleResumeUpload}
          />
          <button
            type="button"
            className="btn-secondary btn-sm"
            onClick={() => fileInputRef.current?.click()}
            disabled={isUploadingResume || isSendingBatch}
          >
            {isUploadingResume ? 'Uploading...' : 'Upload Resume PDF'}
          </button>
        </div>
      </header>

      {resumeUploadError && (
        <div className="alert alert-error" style={{ marginBottom: '1rem' }}>
          {resumeUploadError}
        </div>
      )}

      <section className="card">
        <div className="card-title">
          <span>Auto-Find Jobs &amp; Generate Emails (Free AI)</span>
        </div>
        <form onSubmit={handleAutoGenerate} className="auto-gen-form">
          <input
            type="text"
            value={searchKeywords}
            onChange={(e) => setSearchKeywords(e.target.value)}
            placeholder="Keywords (e.g. Python, Backend, Intern, SDE)"
            disabled={isAutoGenerating || isSendingBatch}
          />
          <select
            value={searchLimit}
            onChange={(e) => setSearchLimit(Number(e.target.value))}
            disabled={isAutoGenerating || isSendingBatch}
            aria-label="Max jobs to generate"
          >
            <option value={3}>3 jobs</option>
            <option value={5}>5 jobs</option>
            <option value={10}>10 jobs</option>
          </select>
          <button
            type="submit"
            className="btn-success"
            disabled={isAutoGenerating || isSendingBatch || !resumeStatus?.exists}
          >
            {isAutoGenerating ? 'Searching & Generating...' : 'Find & Generate'}
          </button>
        </form>
        {!geminiConfigured && (
          <div className="alert alert-warn">
            Set <code>GEMINI_API_KEY</code> in <code>.env</code> (free at aistudio.google.com) to
            enable AI email generation.
          </div>
        )}
        {autoGenError && <div className="alert alert-error">{autoGenError}</div>}
        {autoGenStatus && <div className="alert alert-info">{autoGenStatus}</div>}
      </section>

      <section className="card">
        <div className="card-title">
          <span>1. Paste ChatGPT JSON (or Auto-Generated)</span>
        </div>
        <textarea
          value={rawJson}
          onChange={(e) => handleJsonChange(e.target.value)}
          placeholder={SAMPLE_PLACEHOLDER}
          aria-label="ChatGPT JSON input"
        />
        <div className="actions">
          <button
            type="button"
            className="btn-primary"
            onClick={handleParseClick}
            disabled={!rawJson.trim() || isSendingBatch}
          >
            Parse
          </button>
          <button
            type="button"
            className="btn-secondary"
            onClick={handleClear}
            disabled={!rawJson && emails.length === 0}
          >
            Clear
          </button>
          <button
            type="button"
            className="btn-secondary"
            onClick={loadStatusAndHistory}
          >
            Refresh Resume Status
          </button>
        </div>

        {parseError && <div className="alert alert-error">{parseError}</div>}
      </section>

      {emails.length > 0 && (
        <section className="card">
          <div className="card-title">
            <span>2. Email Preview ({emails.length})</span>
            {emails.length > 1 && (
              <div className="batch-controls">
                <label className="delay-label">
                  Delay:
                  <select
                    value={batchDelaySec}
                    onChange={(e) => setBatchDelaySec(Number(e.target.value))}
                    disabled={isSendingBatch}
                  >
                    <option value={0}>0s</option>
                    <option value={2}>2s</option>
                    <option value={5}>5s</option>
                    <option value={10}>10s</option>
                  </select>
                </label>
                {isSendingBatch ? (
                  <button
                    type="button"
                    className="btn-danger"
                    onClick={handleStopBatch}
                  >
                    Stop Batch
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn-success"
                    onClick={handleSendAll}
                    disabled={sendableCount === 0 || !resumeStatus?.exists}
                  >
                    Send All ({sendableCount})
                  </button>
                )}
              </div>
            )}
          </div>

          {!resumeStatus?.exists && (
            <div className="alert alert-warn" style={{ marginBottom: '1rem' }}>
              Place your PDF resume at <code>./assets/resume.pdf</code> before sending.
            </div>
          )}

          {emails.map((email, index) => {
            const duplicate =
              !email.validationError &&
              email.status === 'Pending' &&
              isDuplicateInHistory(email.recipient, email.subject);

            const canSend =
              !email.validationError &&
              email.status !== 'Sending' &&
              email.status !== 'Sent' &&
              email.status !== 'Label Applied' &&
              Boolean(resumeStatus?.exists) &&
              !isSendingBatch;

            return (
              <div
                key={email.id}
                className="card"
                style={{ marginBottom: index === emails.length - 1 ? 0 : '1rem' }}
              >
                <div className="card-title">
                  <span>Email #{index + 1}</span>
                  <div className="batch-controls">
                    <span className={getStatusBadgeClass(email.status)}>{email.status}</span>
                    {email.status !== 'Sending' && !isSendingBatch && (
                      <button
                        type="button"
                        className="btn-secondary btn-sm"
                        onClick={() => handleRemoveEmail(email.id)}
                        title="Remove from list"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                </div>

                <div className="preview-meta">
                  <span className="preview-label">To:</span>
                  <span>{email.recipient || <em>Missing</em>}</span>
                  <span className="preview-label">Subject:</span>
                  <span>{email.subject || <em>Missing</em>}</span>
                  <span className="preview-label">Attachment:</span>
                  <span>
                    {resumeStatus?.exists
                      ? `${resumeStatus.filename} (${formatBytes(resumeStatus.sizeBytes)})`
                      : 'resume.pdf (missing)'}
                  </span>
                </div>

                <div className="preview-body">{email.body || <em>Empty body</em>}</div>

                {email.validationError && (
                  <div className="alert alert-error">{email.validationError}</div>
                )}

                {duplicate && (
                  <div className="alert alert-warn">
                    <div>
                      Already sent to <strong>{email.recipient}</strong> with this subject.
                    </div>
                    <label className="checkbox-row" style={{ marginTop: '0.4rem' }}>
                      <input
                        type="checkbox"
                        checked={Boolean(email.allowDuplicate)}
                        onChange={(e) =>
                          updateEmailState(email.id, { allowDuplicate: e.target.checked })
                        }
                      />
                      Allow duplicate resend
                    </label>
                  </div>
                )}

                {email.error && <div className="alert alert-error">{email.error}</div>}

                {email.status === 'Label Applied' && (
                  <div className="alert alert-info">
                    Sent successfully &amp; applied Gmail label{' '}
                    <strong>{email.labelName || 'Job Applications'}</strong>.
                    {email.messageId && (
                      <div style={{ fontSize: '0.75rem', marginTop: '0.2rem' }}>
                        Message-ID: <code>{email.messageId}</code>
                      </div>
                    )}
                  </div>
                )}

                {email.status === 'Sent' && (
                  <div className="alert alert-warn">
                    Email sent, but Gmail label could not be applied:{' '}
                    {email.labelError || 'Unknown error'}
                  </div>
                )}

                <div className="actions">
                  <button
                    type="button"
                    className="btn-primary"
                    onClick={() => sendSingleEmail(email)}
                    disabled={!canSend}
                  >
                    {email.status === 'Sending' ? 'Sending...' : 'Send Email'}
                  </button>
                </div>
              </div>
            );
          })}
        </section>
      )}

      <section className="card">
        <div className="card-title">
          <span>3. Sent History ({history.length})</span>
        </div>

        {history.length === 0 ? (
          <p style={{ margin: 0, color: '#6b7280', fontSize: '0.875rem' }}>
            No applications sent yet.
          </p>
        ) : (
          <div className="history-list">
            {history.slice(0, 15).map((item) => (
              <div key={item.id} className="history-item">
                <div className="history-main">
                  <div className="history-recipient">{item.recipient}</div>
                  <div className="history-subject">{item.subject}</div>
                  <div className="history-time">
                    {new Date(item.sentAt).toLocaleString()}
                    {item.error ? ` — ${item.error}` : ''}
                  </div>
                </div>
                <span className={getStatusBadgeClass(item.status)}>{item.status}</span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

export default App;

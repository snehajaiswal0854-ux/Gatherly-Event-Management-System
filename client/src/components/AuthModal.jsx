import { useEffect, useState } from 'react';
import { EMAIL_PATTERN, apiUrl, readApiJson } from '../lib/api';

const API = apiUrl('/api/auth');

const readableError = (error) => {
  if (error instanceof TypeError || error.name === 'TimeoutError' || error.name === 'AbortError') {
    return 'Unable to reach the server right now. Please try again shortly.';
  }
  return error.message;
};

export default function AuthModal({
  mode,
  intentMessage = '',
  onClose,
  onAuthenticated,
}) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!mode) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [mode, onClose]);

  if (!mode) return null;

  const handleSubmit = async (submitEvent) => {
    submitEvent.preventDefault();
    setError('');

    const cleanEmail = email.trim().toLowerCase();
    if (!EMAIL_PATTERN.test(cleanEmail)) {
      setError('Please enter a valid manager email address.');
      return;
    }
    if (!password) {
      setError('Please enter your manager password.');
      return;
    }

    setBusy(true);
    try {
      const response = await fetch(`${API}/login`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail, password }),
        signal: AbortSignal.timeout(10000),
      });
      const data = await readApiJson(response, 'Authentication service');
      if (!data.user) {
        throw new Error('Authentication service returned an incomplete response.');
      }
      onAuthenticated(data.user);
    } catch (submitError) {
      setError(readableError(submitError));
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="auth-page">
      <section className="auth-page__panel" aria-labelledby="auth-page-title">
        <p className="eyebrow">Gatherly · India</p>
        <h1 id="auth-page-title" className="modal__title">
          Event Manager Sign In
        </h1>
        <p className="modal__description">
          {intentMessage || 'Sign in with your authorized Event Manager credentials to manage events and registrations. Visitors do not need an account to book events.'}
        </p>

        {error && <p className="auth-error" role="alert">{error}</p>}

        <form className="auth-form" onSubmit={handleSubmit} noValidate>
          <div className="auth-form__group">
            <label htmlFor="manager-email" className="auth-form__label">Manager Email *</label>
            <input
              id="manager-email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="manager@example.com"
              className="auth-form__input"
            />
          </div>

          <div className="auth-form__group">
            <label htmlFor="manager-password" className="auth-form__label">Password *</label>
            <input
              id="manager-password"
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter manager password"
              className="auth-form__input"
            />
          </div>

          <button type="submit" disabled={busy} className="btn btn--primary btn--full">
            {busy ? 'Signing in…' : 'Sign In as Manager'}
          </button>
        </form>

        <button type="button" className="auth-page__back" onClick={onClose}>
          Back to event browsing
        </button>
      </section>
    </main>
  );
}

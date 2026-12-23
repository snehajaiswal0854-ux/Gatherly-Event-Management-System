import { useEffect, useState } from 'react';
import { EMAIL_PATTERN, apiUrl, readApiJson } from '../lib/api';

const API = apiUrl('/api/auth');

const SECURITY_QUESTIONS = [
  'What was the name of your first pet?',
  'What is your favourite colour?',
  'What was the name of your first school?',
  'What is your favourite food?',
];

const readableError = (error) => {
  if (error instanceof TypeError || error.name === 'TimeoutError' || error.name === 'AbortError') {
    return 'Unable to reach the server right now. Please try again shortly.';
  }
  return error.message;
};

export default function AuthModal({
  mode,
  intentMessage = '',
  onSwitchMode,
  onClose,
  onAuthenticated,
  onForgotPassword,
}) {
  const isRegister = mode === 'register';
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [securityQuestion, setSecurityQuestion] = useState('');
  const [securityAnswer, setSecurityAnswer] = useState('');
  const [rememberMe, setRememberMe] = useState(false);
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

    const cleanName = name.trim();
    const cleanEmail = email.trim().toLowerCase();
    if (isRegister && (cleanName.length < 2 || cleanName.length > 100)) {
      setError('Please enter your full name (2–100 characters).');
      return;
    }
    if (!EMAIL_PATTERN.test(cleanEmail)) {
      setError('Please enter a valid email address.');
      return;
    }
    if (!password) {
      setError('Please enter your password.');
      return;
    }
    if (isRegister && (password.length < 8 || password.length > 72)) {
      setError('Password must be 8–72 characters long.');
      return;
    }
    if (isRegister && confirmPassword && confirmPassword !== password) {
      setError('Passwords do not match.');
      return;
    }
    if (isRegister && !SECURITY_QUESTIONS.includes(securityQuestion)) {
      setError('Select a security question.');
      return;
    }
    if (isRegister && securityAnswer.trim().length < 2) {
      setError('Enter a security answer (at least 2 characters).');
      return;
    }

    setBusy(true);
    try {
      const response = await fetch(`${API}/${isRegister ? 'register' : 'login'}`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          isRegister
            ? {
                name: cleanName,
                email: cleanEmail,
                password,
                confirmPassword,
                securityQuestion: securityQuestion.trim(),
                securityAnswer,
              }
            : { email: cleanEmail, password, rememberMe }
        ),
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
          {isRegister ? 'Create Your Account' : 'Sign In to Gatherly'}
        </h1>
        <p className="modal__description">
          {intentMessage || (isRegister
            ? 'Create a free account to keep all your bookings in one place and manage cancellations easily. You can also book events as a guest.'
            : 'Sign in to view your bookings, cancel eligible bookings, and track refunds. Event Managers can sign in here too.')}
        </p>

        {error && <p className="auth-error" role="alert">{error}</p>}

        <form className="auth-form" onSubmit={handleSubmit} noValidate>
          {isRegister && (
            <div className="auth-form__group">
              <label htmlFor="auth-name" className="auth-form__label">Full Name *</label>
              <input
                id="auth-name"
                type="text"
                required
                minLength={2}
                maxLength={100}
                autoComplete="name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Your full name"
                className="auth-form__input"
              />
            </div>
          )}

          <div className="auth-form__group">
            <label htmlFor="auth-email" className="auth-form__label">Email Address *</label>
            <input
              id="auth-email"
              type="email"
              required
              maxLength={254}
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.in"
              className="auth-form__input"
            />
          </div>

          <div className="auth-form__group">
            <label htmlFor="auth-password" className="auth-form__label">Password *</label>
            <input
              id="auth-password"
              type="password"
              required
              minLength={isRegister ? 8 : undefined}
              maxLength={72}
              autoComplete={isRegister ? 'new-password' : 'current-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={isRegister ? 'At least 8 characters' : 'Enter your password'}
              className="auth-form__input"
            />
          </div>

          {isRegister && (
            <div className="auth-form__group">
              <label htmlFor="auth-confirm-password" className="auth-form__label">Confirm Password *</label>
              <input
                id="auth-confirm-password"
                type="password"
                required
                minLength={8}
                maxLength={72}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Repeat your password"
                className="auth-form__input"
              />
            </div>
          )}

          {isRegister && (
            <div className="auth-form__group">
              <label htmlFor="auth-security-question" className="auth-form__label">Security Question *</label>
              <select
                id="auth-security-question"
                required
                value={securityQuestion}
                onChange={(e) => setSecurityQuestion(e.target.value)}
                className="auth-form__input"
              >
                <option value="">Select a security question</option>
                {SECURITY_QUESTIONS.map((question) => (
                  <option key={question} value={question}>{question}</option>
                ))}
              </select>
            </div>
          )}

          {isRegister && (
            <div className="auth-form__group">
              <label htmlFor="auth-security-answer" className="auth-form__label">Security Answer *</label>
              <input
                id="auth-security-answer"
                type="text"
                required
                maxLength={200}
                value={securityAnswer}
                onChange={(e) => setSecurityAnswer(e.target.value)}
                placeholder="Your answer"
                className="auth-form__input"
              />
            </div>
          )}

          {!isRegister && (
            <div style={{ textAlign: 'right', marginTop: '-4px' }}>
              <button
                type="button"
                className="btn btn--text"
                onClick={() => {
                  setError('');
                  if (onForgotPassword) onForgotPassword();
                  else window.location.assign('/forgot-password');
                }}
              >
                Forgot Password?
              </button>
            </div>
          )}

          {!isRegister && (
            <div className="auth-form__group" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <input
                id="auth-remember-me"
                type="checkbox"
                checked={rememberMe}
                onChange={(e) => setRememberMe(e.target.checked)}
              />
              <label htmlFor="auth-remember-me" className="auth-form__label" style={{ margin: 0 }}>Remember me / Stay logged in</label>
            </div>
          )}

          <button type="submit" disabled={busy} className="btn btn--primary btn--full">
            {busy
              ? (isRegister ? 'Creating account…' : 'Signing in…')
              : (isRegister ? 'Create Account' : 'Sign In')}
          </button>
        </form>

        <p className="auth-switch">
          {isRegister ? 'Already have an account? ' : 'New to Gatherly? '}
          <button
            type="button"
            className="btn btn--text"
            onClick={() => {
              setError('');
              onSwitchMode?.(isRegister ? 'login' : 'register');
            }}
          >
            {isRegister ? 'Sign In' : 'Create Account'}
          </button>
        </p>

        <button type="button" className="auth-page__back" onClick={onClose}>
          Back to event browsing
        </button>
      </section>
    </main>
  );
}

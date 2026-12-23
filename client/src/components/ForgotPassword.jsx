import { useState } from 'react';
import { EMAIL_PATTERN, apiUrl, readApiJson } from '../lib/api';

const API = apiUrl('/api/auth');

const readableError = (error) => {
  if (error instanceof TypeError || error.name === 'TimeoutError' || error.name === 'AbortError') {
    return 'Unable to reach the server right now. Please try again shortly.';
  }
  return error.message;
};

export default function ForgotPassword({ onBackToLogin }) {
  const [step, setStep] = useState(1);
  const [email, setEmail] = useState('');
  const [securityQuestion, setSecurityQuestion] = useState('');
  const [securityAnswer, setSecurityAnswer] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  const handleEmailSubmit = async (event) => {
    event.preventDefault();
    setError('');
    const cleanEmail = email.trim().toLowerCase();
    if (!EMAIL_PATTERN.test(cleanEmail)) {
      setError('Please enter a valid email address.');
      return;
    }
    setBusy(true);
    try {
      const response = await fetch(`${API}/forgot-password`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail }),
        signal: AbortSignal.timeout(10000),
      });
      const data = await readApiJson(response, 'Password recovery');
      if (!data.securityQuestion) {
        setError('No security question is set for this account. Please sign in and set one first.');
        return;
      }
      setSecurityQuestion(data.securityQuestion);
      setStep(2);
    } catch (submitError) {
      setError(readableError(submitError));
    } finally {
      setBusy(false);
    }
  };

  const handleAnswerSubmit = async (event) => {
    event.preventDefault();
    setError('');
    const cleanEmail = email.trim().toLowerCase();
    if (!securityAnswer.trim()) {
      setError('Please enter your security answer.');
      return;
    }
    setBusy(true);
    try {
      const response = await fetch(`${API}/verify-security-answer`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail, securityAnswer }),
        signal: AbortSignal.timeout(10000),
      });
      const data = await readApiJson(response, 'Password recovery');
      if (!data.resetToken) {
        throw new Error('Recovery service returned an incomplete response.');
      }
      setResetToken(data.resetToken);
      setStep(3);
    } catch (submitError) {
      setError(readableError(submitError));
    } finally {
      setBusy(false);
    }
  };

  const handleResetSubmit = async (event) => {
    event.preventDefault();
    setError('');
    if (password.length < 8 || password.length > 72) {
      setError('Password must be 8–72 characters long.');
      return;
    }
    if (confirmPassword !== password) {
      setError('Passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      const response = await fetch(`${API}/reset-password`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: email.trim().toLowerCase(),
          resetToken,
          password,
          confirmPassword,
        }),
        signal: AbortSignal.timeout(10000),
      });
      const data = await readApiJson(response, 'Password recovery');
      setMessage(data.message || 'Password updated successfully. Please sign in.');
      setStep(4);
    } catch (submitError) {
      setError(readableError(submitError));
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="auth-page">
      <section className="auth-page__panel" aria-labelledby="forgot-title">
        <p className="eyebrow">Gatherly · India</p>
        <h1 id="forgot-title" className="modal__title">Reset Your Password</h1>
        <p className="modal__description">
          Use your security question to verify your identity and set a new password.
        </p>

        {error && <p className="auth-error" role="alert">{error}</p>}
        {message && <p className="auth-confirmation__copy" role="status">{message}</p>}

        {step === 1 && (
          <form className="auth-form" onSubmit={handleEmailSubmit} noValidate>
            <div className="auth-form__group">
              <label htmlFor="forgot-email" className="auth-form__label">Email Address *</label>
              <input
                id="forgot-email"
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
            <button type="submit" disabled={busy} className="btn btn--primary btn--full">
              {busy ? 'Checking…' : 'Continue'}
            </button>
          </form>
        )}

        {step === 2 && (
          <form className="auth-form" onSubmit={handleAnswerSubmit} noValidate>
            <div className="auth-form__group">
              <label className="auth-form__label">Security Question</label>
              <p className="dashboard__email" style={{ marginTop: 0 }}>{securityQuestion}</p>
            </div>
            <div className="auth-form__group">
              <label htmlFor="forgot-answer" className="auth-form__label">Your Answer *</label>
              <input
                id="forgot-answer"
                type="text"
                required
                value={securityAnswer}
                onChange={(e) => setSecurityAnswer(e.target.value)}
                placeholder="Enter your answer"
                className="auth-form__input"
              />
            </div>
            <button type="submit" disabled={busy} className="btn btn--primary btn--full">
              {busy ? 'Verifying…' : 'Verify Answer'}
            </button>
          </form>
        )}

        {step === 3 && (
          <form className="auth-form" onSubmit={handleResetSubmit} noValidate>
            <div className="auth-form__group">
              <label htmlFor="forgot-password" className="auth-form__label">New Password *</label>
              <input
                id="forgot-password"
                type="password"
                required
                minLength={8}
                maxLength={72}
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 8 characters"
                className="auth-form__input"
              />
            </div>
            <div className="auth-form__group">
              <label htmlFor="forgot-confirm" className="auth-form__label">Confirm New Password *</label>
              <input
                id="forgot-confirm"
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
            <button type="submit" disabled={busy} className="btn btn--primary btn--full">
              {busy ? 'Updating…' : 'Update Password'}
            </button>
          </form>
        )}

        {step === 4 && (
          <div className="dashboard__actions">
            <button type="button" className="btn btn--primary" onClick={onBackToLogin}>
              Back to Sign In
            </button>
          </div>
        )}

        {step < 4 && (
          <button type="button" className="auth-page__back" onClick={onBackToLogin}>
            Back to sign in
          </button>
        )}
      </section>
    </main>
  );
}

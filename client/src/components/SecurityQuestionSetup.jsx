import { useState } from 'react';
import { apiUrl, readApiJson } from '../lib/api';

const SECURITY_QUESTIONS = [
  'What was the name of your first pet?',
  'What is your favourite colour?',
  'What was the name of your first school?',
  'What is your favourite food?',
];

const API = apiUrl('/api/auth');

export default function SecurityQuestionSetup({ onSaved, onSkip }) {
  const [securityQuestion, setSecurityQuestion] = useState('');
  const [securityAnswer, setSecurityAnswer] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError('');
    if (!SECURITY_QUESTIONS.includes(securityQuestion)) {
      setError('Select a security question.');
      return;
    }
    if (securityAnswer.trim().length < 2) {
      setError('Enter a security answer (at least 2 characters).');
      return;
    }
    setBusy(true);
    try {
      const response = await fetch(`${API}/set-security-question`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          securityQuestion: securityQuestion.trim(),
          securityAnswer,
          currentPassword: currentPassword || undefined,
        }),
        signal: AbortSignal.timeout(10000),
      });
      const data = await readApiJson(response, 'Security question');
      if (data.user) onSaved?.(data.user);
    } catch (submitError) {
      setError(submitError.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-confirmation" role="dialog" aria-modal="true" style={{ position: 'fixed', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,0.45)', zIndex: 1000 }}>
      <section className="auth-page__panel" style={{ maxWidth: 480, width: '92%' }}>
        <p className="eyebrow">Gatherly · India</p>
        <h2 className="modal__title">Set a Security Question</h2>
        <p className="modal__description">
          Your account does not have a security question yet. Set one now so you can recover your password later.
        </p>
        {error && <p className="auth-error" role="alert">{error}</p>}
        <form className="auth-form" onSubmit={handleSubmit} noValidate>
          <div className="auth-form__group">
            <label className="auth-form__label">Security Question *</label>
            <select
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
          <div className="auth-form__group">
            <label className="auth-form__label">Security Answer *</label>
            <input
              type="text"
              required
              maxLength={200}
              value={securityAnswer}
              onChange={(e) => setSecurityAnswer(e.target.value)}
              placeholder="Your answer"
              className="auth-form__input"
            />
          </div>
          <div className="auth-form__group">
            <label className="auth-form__label">Current Password (optional)</label>
            <input
              type="password"
              maxLength={72}
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="Enter current password to confirm"
              className="auth-form__input"
            />
          </div>
          <div className="dashboard__actions">
            <button type="submit" disabled={busy} className="btn btn--primary">
              {busy ? 'Saving…' : 'Save Security Question'}
            </button>
            {onSkip && (
              <button type="button" className="btn btn--outline" onClick={onSkip}>
                Skip for now
              </button>
            )}
          </div>
        </form>
      </section>
    </div>
  );
}

import { useEffect, useState } from 'react';
import { GoogleLogin, GoogleOAuthProvider } from '@react-oauth/google';
import { apiUrl, readApiJson } from '../lib/api';

const API = apiUrl('/api/auth');
const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID;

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

  const handleGoogleSuccess = async (credentialResponse) => {
    setError('');
    setBusy(true);
    try {
      const response = await fetch(`${API}/google`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ credential: credentialResponse.credential }),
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
          {intentMessage || 'Sign in with your authorized Google account to manage events and registrations. Visitors do not need an account to book events.'}
        </p>

        {error && <p className="auth-error" role="alert">{error}</p>}

        {!GOOGLE_CLIENT_ID ? (
          <p className="auth-error" role="alert">
            Google Sign-In is not configured yet. Please set VITE_GOOGLE_CLIENT_ID in client/.env.
          </p>
        ) : (
          <div style={{ display: 'flex', justifyContent: 'center', margin: '1.5rem 0', opacity: busy ? 0.6 : 1 }}>
            <GoogleOAuthProvider clientId={GOOGLE_CLIENT_ID}>
              <GoogleLogin
                onSuccess={handleGoogleSuccess}
                onError={() => setError('Google Sign-In failed. Please try again.')}
                text="continue_with"
                shape="rectangular"
                size="large"
                useOneTap={false}
              />
            </GoogleOAuthProvider>
          </div>
        )
        }

        <button type="button" className="auth-page__back" onClick={onClose}>
          Back to event browsing
        </button>
      </section>
    </main>
  );
}
import { useState } from 'react';
import { EMAIL_PATTERN, apiUrl, isValidMobile, readApiJson } from '../lib/api';

const SUPPORT_EMAIL = (import.meta.env?.VITE_SUPPORT_EMAIL || '').trim();
const SUPPORT_PHONE = (import.meta.env?.VITE_SUPPORT_PHONE || '').trim();
const WHATSAPP_NUMBER = (import.meta.env?.VITE_WHATSAPP_NUMBER || '').trim();
const BUSINESS_ADDRESS = (import.meta.env?.VITE_BUSINESS_ADDRESS || '').trim();

export default function ContactPage({ onBack }) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [successMessage, setSuccessMessage] = useState('');

  const hasVerifiedContactDetails = Boolean(
    SUPPORT_EMAIL || SUPPORT_PHONE || WHATSAPP_NUMBER || BUSINESS_ADDRESS
  );

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSuccessMessage('');

    const cleanName = name.trim();
    const cleanEmail = email.trim().toLowerCase();
    const cleanPhone = phone.trim();
    const cleanSubject = subject.trim();
    const cleanMessage = message.trim();

    if (cleanName.length < 2 || cleanName.length > 100) {
      setError('Please enter your full name (2–100 characters).');
      return;
    }
    if (!EMAIL_PATTERN.test(cleanEmail)) {
      setError('Please enter a valid email address.');
      return;
    }
    if (cleanPhone && !isValidMobile(cleanPhone)) {
      setError('Please enter a valid 10–15 digit phone number, or leave it blank.');
      return;
    }
    if (cleanSubject.length < 3 || cleanSubject.length > 160) {
      setError('Please enter a subject (3–160 characters).');
      return;
    }
    if (cleanMessage.length < 10 || cleanMessage.length > 5000) {
      setError('Please enter a message of at least 10 characters.');
      return;
    }

    setBusy(true);
    try {
      const response = await fetch(apiUrl('/api/contact'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: cleanName,
          email: cleanEmail,
          ...(cleanPhone ? { phone: cleanPhone } : {}),
          subject: cleanSubject,
          message: cleanMessage,
        }),
        signal: AbortSignal.timeout(10000),
      });
      const data = await readApiJson(response, 'Enquiry service');
      setSuccessMessage(data.message);
      setName('');
      setEmail('');
      setPhone('');
      setSubject('');
      setMessage('');
    } catch (submitError) {
      setError(submitError.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="dashboard section">
      <div className="container">
        <p className="eyebrow">Get in Touch</p>
        <h1 className="section-title">Contact Gatherly</h1>
        <p className="hero__description" style={{ marginTop: '12px' }}>
          Have a question about an event, ticket registration, or hosting with us? Send an enquiry below and our team will follow up at your email address.
        </p>

        <div className={`contact-grid ${hasVerifiedContactDetails ? 'contact-grid--split' : ''}`}>
          <section className="dashboard__panel" aria-labelledby="contact-form-heading">
            <h2 id="contact-form-heading" className="dashboard__title">Send an Enquiry</h2>

            {successMessage && (
              <div className="auth-confirmation" role="status">
                <p className="auth-confirmation__copy" style={{ marginBottom: 0 }}>{successMessage}</p>
              </div>
            )}
            {error && <p className="auth-error" role="alert">{error}</p>}

            <form className="auth-form" onSubmit={handleSubmit} noValidate>
              <div className="registration-form__grid">
                <div className="auth-form__group">
                  <label htmlFor="contact-name" className="auth-form__label">Full Name *</label>
                  <input
                    id="contact-name"
                    type="text"
                    required
                    minLength={2}
                    maxLength={100}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Your full name"
                    className="auth-form__input"
                  />
                </div>

                <div className="auth-form__group">
                  <label htmlFor="contact-email" className="auth-form__label">Email Address *</label>
                  <input
                    id="contact-email"
                    type="email"
                    required
                    maxLength={254}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.in"
                    className="auth-form__input"
                  />
                </div>

                <div className="auth-form__group">
                  <label htmlFor="contact-phone" className="auth-form__label">Phone Number (optional)</label>
                  <input
                    id="contact-phone"
                    type="tel"
                    maxLength={20}
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+91 98765 43210"
                    className="auth-form__input"
                  />
                </div>

                <div className="auth-form__group">
                  <label htmlFor="contact-subject" className="auth-form__label">Subject *</label>
                  <input
                    id="contact-subject"
                    type="text"
                    required
                    minLength={3}
                    maxLength={160}
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    placeholder="Registration help, event question..."
                    className="auth-form__input"
                  />
                </div>
              </div>

              <div className="auth-form__group">
                <label htmlFor="contact-message" className="auth-form__label">Message *</label>
                <textarea
                  id="contact-message"
                  required
                  minLength={10}
                  maxLength={5000}
                  rows={5}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="Tell us how we can help..."
                  className="auth-form__input"
                />
              </div>

              <button type="submit" disabled={busy} className="btn btn--primary">
                {busy ? 'Sending enquiry…' : 'Submit Enquiry'}
              </button>
            </form>
          </section>

          {hasVerifiedContactDetails && (
            <aside className="dashboard__panel" aria-labelledby="direct-contact-heading">
              <h2 id="direct-contact-heading" className="dashboard__title">Official Contact Details</h2>
              <ul className="contact-details-list">
                {SUPPORT_EMAIL && (
                  <li>
                    <span className="auth-form__label">Official Support Email</span>
                    <a href={`mailto:${SUPPORT_EMAIL}`} className="btn--text">{SUPPORT_EMAIL}</a>
                  </li>
                )}
                {SUPPORT_PHONE && (
                  <li>
                    <span className="auth-form__label">Official Phone Number</span>
                    <a href={`tel:${SUPPORT_PHONE.replace(/\s+/g, '')}`} className="btn--text">{SUPPORT_PHONE}</a>
                  </li>
                )}
                {WHATSAPP_NUMBER && (
                  <li>
                    <span className="auth-form__label">WhatsApp Contact</span>
                    <a
                      href={`https://wa.me/${WHATSAPP_NUMBER.replace(/[^\d]/g, '')}`}
                      target="_blank"
                      rel="noreferrer"
                      className="btn--text"
                    >
                      {WHATSAPP_NUMBER}
                    </a>
                  </li>
                )}
                {BUSINESS_ADDRESS && (
                  <li>
                    <span className="auth-form__label">Business Location</span>
                    <p>{BUSINESS_ADDRESS}</p>
                  </li>
                )}
              </ul>
            </aside>
          )}
        </div>

        <button type="button" className="auth-page__back" style={{ marginTop: '24px' }} onClick={onBack}>
          Back to event browsing
        </button>
      </div>
    </main>
  );
}

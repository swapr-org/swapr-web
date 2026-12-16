import { useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { useAuth, type AuthResult } from './auth';
import { usePageTitle } from './usePageTitle';

const minimumPasswordLength = 6;
const passwordRule = 'At least 6 characters';
const passwordTooShort = 'Password must be at least 6 characters.';

type SubmitResult = AuthResult & { done?: boolean };

interface FormProps {
  title: string;
  submitLabel: string;
  pendingLabel: string;
  submit: (email: string, password: string) => Promise<SubmitResult>;
  onSuccess?: () => void;
  showEmail?: boolean;
  showPassword?: boolean;
  passwordLabel?: string;
  passwordAutoComplete?: string;
  checkPasswordLength?: boolean;
  doneMessage?: (email: string) => ReactNode;
  footer?: ReactNode;
}

function AuthForm({
  title,
  submitLabel,
  pendingLabel,
  submit,
  onSuccess,
  showEmail = true,
  showPassword = true,
  passwordLabel = 'Password',
  passwordAutoComplete = 'current-password',
  checkPasswordLength = false,
  doneMessage,
  footer,
}: FormProps) {
  usePageTitle(title);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | undefined>();
  const [passwordError, setPasswordError] = useState<string | undefined>();
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(undefined);
    if (checkPasswordLength && password.length < minimumPasswordLength) {
      setPasswordError(passwordTooShort);
      return;
    }
    setSubmitting(true);
    const result = await submit(email, password);
    setSubmitting(false);
    if (!result.ok) {
      setError(result.error);
    } else if (result.done === true) {
      setDone(true);
    } else {
      onSuccess?.();
    }
  }

  const passwordDescription = [checkPasswordLength && 'password-rule', passwordError !== undefined && 'password-error']
    .filter((id) => id !== false)
    .join(' ');

  return (
    <div className="narrow">
      <h1 tabIndex={-1}>{title}</h1>
      {done && doneMessage !== undefined ? (
        doneMessage(email)
      ) : (
        <form className="form" onSubmit={handleSubmit}>
          {showEmail && (
            <label className="field">
              <span>Email</span>
              <input
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(event) => {
                  setEmail(event.target.value);
                  setError(undefined);
                }}
              />
            </label>
          )}
          {showPassword && (
            <div className="field">
              <label htmlFor="password">{passwordLabel}</label>
              <input
                id="password"
                type="password"
                autoComplete={passwordAutoComplete}
                required
                value={password}
                aria-invalid={passwordError !== undefined || undefined}
                aria-describedby={passwordDescription === '' ? undefined : passwordDescription}
                onChange={(event) => {
                  setPassword(event.target.value);
                  setPasswordError(undefined);
                  setError(undefined);
                }}
              />
              {checkPasswordLength && (
                <small id="password-rule" className="hint">
                  {passwordRule}
                </small>
              )}
              {passwordError !== undefined && (
                <p id="password-error" className="error">
                  {passwordError}
                </p>
              )}
            </div>
          )}
          {error !== undefined && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <button type="submit" className="button button-primary" disabled={submitting}>
            {submitting ? pendingLabel : submitLabel}
          </button>
        </form>
      )}
      {footer}
    </div>
  );
}

export function SignInPage() {
  const { signIn } = useAuth();
  return (
    <AuthForm
      title="Sign in"
      submitLabel="Sign in"
      pendingLabel="Signing in…"
      submit={signIn}
      footer={
        <>
          <p>
            <Link to="/forgot-password">Forgot password?</Link>
          </p>
          <p>
            No account yet? <Link to="/sign-up">Sign up</Link>
          </p>
        </>
      }
    />
  );
}

function ConfirmationSent({ email }: { email: string }) {
  const { resendConfirmation } = useAuth();
  const [sending, setSending] = useState(false);
  const [outcome, setOutcome] = useState<AuthResult | undefined>();

  async function resend() {
    setSending(true);
    setOutcome(undefined);
    setOutcome(await resendConfirmation(email));
    setSending(false);
  }

  return (
    <div className="form">
      <p>We sent a confirmation link to {email}. Open it to finish signing up.</p>
      <button type="button" className="button button-secondary" disabled={sending} onClick={() => void resend()}>
        {sending ? 'Sending…' : 'Resend email'}
      </button>
      {outcome?.ok === true && <p role="status">Email sent again.</p>}
      {outcome?.ok === false && (
        <p className="error" role="alert">
          {outcome.error}
        </p>
      )}
    </div>
  );
}

export function SignUpPage() {
  const { signUp } = useAuth();
  return (
    <AuthForm
      title="Sign up"
      submitLabel="Sign up"
      pendingLabel="Signing up…"
      submit={async (email, password) => {
        const result = await signUp(email, password);
        return result.ok ? { ok: true, done: result.outcome === 'confirmationSent' } : result;
      }}
      doneMessage={(email) => <ConfirmationSent email={email} />}
      passwordAutoComplete="new-password"
      checkPasswordLength
      footer={
        <p>
          Already have an account? <Link to="/sign-in">Sign in</Link>
        </p>
      }
    />
  );
}

export function ForgotPasswordPage() {
  const { requestPasswordReset } = useAuth();
  return (
    <AuthForm
      title="Forgot password"
      submitLabel="Send reset link"
      pendingLabel="Sending…"
      submit={async (email) => {
        const result = await requestPasswordReset(email);
        return result.ok ? { ok: true, done: true } : result;
      }}
      showPassword={false}
      doneMessage={(email) => (
        <p role="status">If an account exists for {email}, we sent a link to reset your password.</p>
      )}
      footer={
        <p>
          <Link to="/sign-in">Back to sign in</Link>
        </p>
      }
    />
  );
}

function hasLinkError(): boolean {
  const fromHash = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  const fromQuery = new URLSearchParams(window.location.search);
  return ['error', 'error_code'].some((key) => fromHash.has(key) || fromQuery.has(key));
}

function ExpiredLink() {
  usePageTitle('Set new password');
  return (
    <div className="narrow">
      <h1 tabIndex={-1}>Set new password</h1>
      <p role="alert">This reset link has expired or was already used.</p>
      <Link className="button button-primary" to="/forgot-password">
        Request a new link
      </Link>
    </div>
  );
}

export function ResetPasswordPage() {
  const { status, updatePassword } = useAuth();
  const navigate = useNavigate();
  const [linkFailed] = useState(hasLinkError);

  if (linkFailed || status === 'signedOut') {
    return <ExpiredLink />;
  }

  if (status === 'loading') {
    return <p>Loading…</p>;
  }

  return (
    <AuthForm
      title="Set new password"
      submitLabel="Set password"
      pendingLabel="Saving…"
      submit={(_email, password) => updatePassword(password)}
      onSuccess={() => navigate('/', { replace: true })}
      showEmail={false}
      passwordLabel="New password"
      passwordAutoComplete="new-password"
      checkPasswordLength
    />
  );
}

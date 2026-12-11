import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { useAuth } from './auth';

interface AuthFormProps {
  title: string;
  submit: (email: string, password: string) => Promise<string | undefined>;
  passwordAutoComplete: string;
  switchPrompt: string;
  switchLabel: string;
  switchTo: string;
}

function AuthForm({ title, submit, passwordAutoComplete, switchPrompt, switchLabel, switchTo }: AuthFormProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | undefined>();
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setError(undefined);
    const message = await submit(email, password);
    setSubmitting(false);
    setError(message);
  }

  return (
    <div className="narrow">
      <h1>{title}</h1>
      <form className="form" onSubmit={handleSubmit}>
        <label className="field">
          <span>Email</span>
          <input
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
        </label>
        <label className="field">
          <span>Password</span>
          <input
            type="password"
            autoComplete={passwordAutoComplete}
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        </label>
        {error !== undefined && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" disabled={submitting}>
          {title}
        </button>
      </form>
      <p>
        {switchPrompt} <Link to={switchTo}>{switchLabel}</Link>
      </p>
    </div>
  );
}

export function SignInPage() {
  const { signIn } = useAuth();
  return (
    <AuthForm
      title="Sign in"
      submit={signIn}
      passwordAutoComplete="current-password"
      switchPrompt="No account yet?"
      switchLabel="Sign up"
      switchTo="/sign-up"
    />
  );
}

export function SignUpPage() {
  const { signUp } = useAuth();
  return (
    <AuthForm
      title="Sign up"
      submit={signUp}
      passwordAutoComplete="new-password"
      switchPrompt="Already have an account?"
      switchLabel="Sign in"
      switchTo="/sign-in"
    />
  );
}

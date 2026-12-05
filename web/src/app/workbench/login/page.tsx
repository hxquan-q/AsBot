// Layout from the shadcn/ui login-03 block (https://ui.shadcn.com/blocks, MIT).
// AsBot: the social logins, terms note and sign-up link are removed; the form
// signs in with an employee ID and password.
import { useState, useSyncExternalStore, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate } from 'react-router-dom';
import { BriefcaseBusinessIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
} from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { getToken, login, subscribeToken } from '../api';
import { failureText } from '../errors';

export default function WorkbenchLoginPage() {
  const { t } = useTranslation();
  const token = useSyncExternalStore(subscribeToken, getToken);
  const [userId, setUserId] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  if (token) return <Navigate to="/workbench" replace />;

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setSubmitting(true);
    setError('');
    try {
      // The new token re-renders this page, which then goes to the workbench.
      await login(userId.trim(), password);
    } catch (failure) {
      setError(failureText(t, failure));
      setSubmitting(false);
    }
  }

  return (
    <div className="bg-muted flex min-h-svh flex-col items-center justify-center gap-6 p-6 md:p-10">
      <div className="flex w-full max-w-sm flex-col gap-6">
        <div className="flex items-center gap-2 self-center font-medium">
          <div className="bg-primary text-primary-foreground flex size-6 items-center justify-center rounded-md">
            <BriefcaseBusinessIcon className="size-4" />
          </div>
          {t('workbench.title')}
        </div>
        <Card>
          <CardHeader className="text-center">
            <CardTitle className="text-xl">
              {t('workbench.login.title')}
            </CardTitle>
            <CardDescription>
              {t('workbench.login.description')}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit}>
              <FieldGroup>
                <Field>
                  <FieldLabel htmlFor="workbench-user-id">
                    {t('workbench.login.userId')}
                  </FieldLabel>
                  <Input
                    id="workbench-user-id"
                    autoComplete="username"
                    value={userId}
                    onChange={(event) => setUserId(event.target.value)}
                    required
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="workbench-password">
                    {t('workbench.login.password')}
                  </FieldLabel>
                  <Input
                    id="workbench-password"
                    type="password"
                    autoComplete="current-password"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    required
                  />
                </Field>
                {error && <FieldError>{error}</FieldError>}
                <Field>
                  <Button type="submit" disabled={submitting}>
                    {submitting
                      ? t('workbench.login.submitting')
                      : t('workbench.login.submit')}
                  </Button>
                </Field>
              </FieldGroup>
            </form>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

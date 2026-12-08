// Adapted from StaffDeck (https://github.com/OpenBMB/StaffDeck)
// frontend-enterprise/src/pages/LoginPage.tsx (the header bar from
// frontend-enterprise/src/components/AppHeader.tsx)
// @ 8d8293284082dba7eb76181391dc2f9ee6de55f6, Apache License 2.0
// (see ../workbench/third_party/staffdeck/LICENSE).
// Modified for AsBot: the form shows at once instead of behind a "登录"
// button; the account field takes an email (administrator login, with the
// TOTP step) or an employee ID (workbench login), validated by react-hook-form
// with its messages shown under the fields; the forgot-password link, the
// LangBot Account and passkey buttons, the terms notice, the account-info
// loading and load-error states and the already-signed-in check are AsBot's;
// the header holds AsBot's brand, the language selector and the theme toggle;
// the product preview image is dropped; colours come from theme tokens, icons
// from lucide and texts are translated.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { startAuthentication } from '@simplewebauthn/browser';
import {
  AlertCircle,
  ArrowLeft,
  CircleX,
  Eye,
  EyeOff,
  Fingerprint,
  KeyRound,
  Layers,
  Loader2,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormMessage,
} from '@/components/ui/form';
import { LanguageSelector } from '@/components/ui/language-selector';
import { ThemeToggle } from '@/components/ui/theme-toggle';
import { LoadingSpinner } from '@/components/ui/loading-spinner';
import { BrandLogo, PRODUCT_NAME } from '@/components/shell/brand';
import { cn } from '@/lib/utils';
import {
  beginAuthenticatedSession,
  bootstrapWorkspaceSession,
  clearPendingInvitationToken,
  getPendingInvitationToken,
  httpClient,
} from '@/app/infra/http';
import { login as employeeLogin } from '@/app/workbench/api';
import { failureText } from '@/app/workbench/errors';

// The account field takes an email, or an employee ID, which has no "@".
const formSchema = (t: (key: string) => string) =>
  z.object({
    email: z
      .string()
      .trim()
      .min(1, t('workbench.login.accountPlaceholder'))
      .refine(
        (value) => !value.includes('@') || z.email().safeParse(value).success,
        t('common.invalidEmail'),
      ),
    password: z.string().min(1, t('common.emptyPassword')),
  });

const TERMINAL_INVITATION_ERROR_CODES = new Set([
  'invitation_invalid',
  'invitation_expired',
  'invitation_revoked',
  'invitation_used',
  'invitation_email_mismatch',
]);

// StaffDeck's field box; its border tells the state.
const FIELD_CLASS =
  'flex h-[44px] w-full items-center gap-[8px] rounded-[10px] border bg-background px-[16px] transition-colors';
const FIELD_INPUT_CLASS =
  'min-w-0 flex-1 border-0 bg-transparent text-[14px] text-foreground outline-none placeholder:text-muted-foreground';
const FIELD_BUTTON_CLASS =
  'grid size-[18px] shrink-0 place-items-center text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:text-foreground';
const SUBMIT_CLASS =
  'mt-[24px] flex h-[40px] min-w-[120px] items-center justify-center gap-[6px] self-center rounded-[10px] bg-primary px-[24px] text-[16px] font-normal text-primary-foreground transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-60';
const METHOD_BUTTON_CLASS =
  'flex h-[44px] w-full items-center justify-center gap-[8px] rounded-[10px] text-[14px] transition-colors disabled:cursor-not-allowed disabled:opacity-60';
const NOTICE_LINK_CLASS = 'underline transition-colors hover:text-foreground';

/** Red on error, dark once filled, light while empty and not focused. */
function fieldBorder(error: boolean, filled: boolean) {
  if (error) return 'border-destructive';
  return filled
    ? 'border-foreground'
    : 'border-border focus-within:border-foreground';
}

/** The signed-out frame: the header bar and the hero above `children`. */
function LoginFrame({ children }: { children: React.ReactNode }) {
  const { t } = useTranslation();
  return (
    <div className="relative flex min-h-screen flex-col bg-background">
      <header className="flex h-[60px] w-full shrink-0 items-center gap-[16px] px-[32px]">
        <div className="min-w-0 flex-1">
          <BrandLogo markSize={28} />
        </div>
        <div className="flex shrink-0 items-center gap-[8px]">
          <LanguageSelector />
          <ThemeToggle />
        </div>
      </header>

      <main className="flex flex-1 flex-col items-center px-[32px] pb-[60px]">
        <div className="flex w-full flex-col items-center pt-[60px]">
          <span className="flex items-center justify-center rounded-[10px] border-[0.5px] border-border bg-muted px-[20px] py-[6px] text-center text-[14px] text-muted-foreground">
            {t('common.loginHeroTag')}
          </span>
          <h1 className="mt-[6px] text-center text-[34px] font-semibold leading-[48px] tracking-[1.08px] text-balance text-foreground sm:text-[54px] sm:leading-[80px]">
            {PRODUCT_NAME}
            <br />
            {t('common.loginHeroTitle')}
          </h1>
          {children}
        </div>
      </main>
    </div>
  );
}

export default function Login() {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const [spaceLoading, setSpaceLoading] = useState(false);
  const [showLocalLogin, setShowLocalLogin] = useState(false);
  const [showSpaceLogin, setShowSpaceLogin] = useState(false);
  const [showPasskeyLogin, setShowPasskeyLogin] = useState(false);
  const [passkeyLoading, setPasskeyLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  // Second-factor step: primary credentials passed, awaiting a TOTP or recovery code.
  const [totpStep, setTotpStep] = useState(false);
  const [pendingEmail, setPendingEmail] = useState('');
  // Issued alongside `totp_required`; required to complete the second factor.
  const [totpChallengeToken, setTotpChallengeToken] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [totpLoading, setTotpLoading] = useState(false);
  const [useRecoveryCode, setUseRecoveryCode] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retrying, setRetrying] = useState(false);
  const autoSpaceLoginStarted = useRef(false);

  const form = useForm<z.infer<ReturnType<typeof formSchema>>>({
    resolver: zodResolver(formSchema(t)),
    defaultValues: {
      email: '',
      password: '',
    },
  });

  useEffect(() => {
    checkAccountInfo();
  }, []);

  async function checkAccountInfo() {
    try {
      setLoadError(null);
      const res = await httpClient.getAccountInfo();
      if (!res.initialized) {
        navigate('/register');
        return;
      }
      setShowLocalLogin(res.password_login_enabled !== false);
      setShowSpaceLogin(res.space_login_enabled !== false);
      // Passkeys are OSS-only: the core reports explicit false on cloud, so an
      // absent flag must not be read as "enabled".
      setShowPasskeyLogin(
        res.passkey_login_enabled === true || res.passkey_supported === true,
      );
      setLoading(false);

      // Also check if already logged in
      checkIfAlreadyLoggedIn();
    } catch (err) {
      let detail = '';
      if (err instanceof Error) {
        detail = err.message;
      } else if (
        err &&
        typeof err === 'object' &&
        'msg' in err &&
        typeof (err as Record<string, unknown>).msg === 'string'
      ) {
        detail = (err as Record<string, unknown>).msg as string;
      }
      setLoadError(detail || t('common.loginLoadError'));
      setLoading(false);
    }
  }

  async function handleRetry() {
    setRetrying(true);
    setLoading(true);
    setLoadError(null);
    await checkAccountInfo();
    setRetrying(false);
  }

  function checkIfAlreadyLoggedIn() {
    httpClient
      .checkUserToken()
      .then(async (res) => {
        if (res.token) {
          await finishLogin(res.token);
        }
      })
      .catch(() => {});
  }

  async function finishLogin(
    token: string,
    username?: string,
  ): Promise<boolean> {
    beginAuthenticatedSession(token, username);

    const invitationToken = getPendingInvitationToken();
    let preferredWorkspaceUuid: string | undefined;
    if (invitationToken) {
      try {
        const response =
          await httpClient.acceptWorkspaceInvitation(invitationToken);
        beginAuthenticatedSession(response.token, username);
        preferredWorkspaceUuid = response.workspace_uuid;
        clearPendingInvitationToken();
      } catch (error) {
        const apiError = error as { code?: string };
        const errorCode =
          typeof apiError.code === 'string'
            ? apiError.code
            : 'invitation_accept_failed';
        const invitationPath = TERMINAL_INVITATION_ERROR_CODES.has(errorCode)
          ? `/invitations/accept?error=${encodeURIComponent(errorCode)}`
          : '/invitations/accept';
        navigate(invitationPath, { replace: true });
        toast.error(
          t(
            errorCode === 'invitation_email_mismatch'
              ? 'workspace.invitationEmailMismatch'
              : 'workspace.invitationAcceptFailed',
          ),
        );
        return false;
      }
    }

    const result = await bootstrapWorkspaceSession({
      preferredWorkspaceUuid,
    });
    if (result.status === 'selection-required') {
      navigate('/workspaces/select?returnTo=%2Fhome', { replace: true });
      return true;
    }
    // An account in no Workspace is an employee's; the workbench is its home.
    navigate(result.status === 'unavailable' ? '/workbench' : '/home');
    return true;
  }

  function onSubmit(values: z.infer<ReturnType<typeof formSchema>>) {
    if (values.email.includes('@')) handleLogin(values.email, values.password);
    // Returned so the form stays submitting, and its button disabled, until
    // the attempt ends: each failed attempt counts toward the employee lockout.
    else return handleEmployeeLogin(values.email, values.password);
  }

  async function handleEmployeeLogin(userId: string, password: string) {
    try {
      beginAuthenticatedSession(await employeeLogin(userId, password));
      navigate('/workbench', { replace: true });
    } catch (error) {
      toast.error(failureText(t, error));
    }
  }

  async function handlePasskeyLogin() {
    setPasskeyLoading(true);
    try {
      const { options, challenge_token } =
        await httpClient.getPasskeyAuthOptions(undefined);
      const authResp = await startAuthentication({ optionsJSON: options });
      const res = await httpClient.verifyPasskeyAuth(challenge_token, authResp);
      // A rejected assertion answers with an error payload and no session, so a
      // missing token means the login failed rather than that the user cancelled.
      if (!res?.token) {
        toast.error(t('common.passkeyLoginFailed'));
        return;
      }
      if (await finishLogin(res.token, res.user)) {
        toast.success(t('common.passkeyLoginSuccess'));
      }
    } catch (error: any) {
      if (error?.name === 'NotAllowedError') {
        // User cancelled the biometric prompt
      } else {
        toast.error(error?.message || t('common.passkeyLoginFailed'));
      }
    } finally {
      setPasskeyLoading(false);
    }
  }

  function handleLogin(username: string, password: string) {
    httpClient
      .authUser(username, password)
      .then(async (res) => {
        if (await finishLogin(res.token, username)) {
          toast.success(t('common.loginSuccess'));
        }
      })
      .catch(
        (error: {
          code?: string;
          msg?: string;
          data?: { challenge_token?: string };
        }) => {
          // The backend answers `totp_required` when the password was correct but
          // a second factor is still outstanding. It also hands back the
          // challenge token that must accompany the code.
          if (error?.code === 'totp_required') {
            setPendingEmail(username);
            setTotpChallengeToken(error?.data?.challenge_token || '');
            setTotpStep(true);
            setUseRecoveryCode(false);
            setTotpCode('');
            return;
          }
          if (error?.code === 'totp_invalid_code') {
            toast.error(t('common.totpInvalidCode'));
            return;
          }
          toast.error(t('common.loginFailed'));
        },
      );
  }

  async function handleTotpSubmit(event: React.FormEvent) {
    event.preventDefault();
    const code = totpCode.trim();
    if (!code) {
      return;
    }
    if (!totpChallengeToken) {
      toast.error(t('common.totpVerifyFailed'));
      return;
    }
    setTotpLoading(true);
    try {
      // The same endpoint accepts both authenticator codes and recovery codes.
      const res = await httpClient.verifyTotpLogin(
        pendingEmail,
        code,
        totpChallengeToken,
      );
      if (await finishLogin(res.token, res.user || pendingEmail)) {
        toast.success(t('common.loginSuccess'));
      }
    } catch (error) {
      const apiError = error as { code?: string };
      toast.error(
        apiError?.code === 'totp_invalid_code'
          ? t('common.totpInvalidCode')
          : t('common.totpVerifyFailed'),
      );
    } finally {
      setTotpLoading(false);
    }
  }

  function handleBackToPassword() {
    setTotpStep(false);
    setTotpChallengeToken('');
    setTotpCode('');
    setUseRecoveryCode(false);
  }

  const handleSpaceLoginClick = useCallback(async () => {
    setSpaceLoading(true);
    try {
      const currentOrigin = window.location.origin;
      const redirectUri = `${currentOrigin}/auth/space/callback`;
      const response = await httpClient.getSpaceAuthorizeUrl(redirectUri);
      window.location.href = response.authorize_url;
    } catch {
      toast.error(t('common.spaceLoginFailed'));
      setSpaceLoading(false);
    }
  }, [t]);

  useEffect(() => {
    if (
      loading ||
      !showSpaceLogin ||
      autoSpaceLoginStarted.current ||
      new URLSearchParams(window.location.search).get('auto') !== 'space'
    ) {
      return;
    }
    autoSpaceLoginStarted.current = true;
    void handleSpaceLoginClick();
  }, [handleSpaceLoginClick, loading, showSpaceLogin]);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <LoadingSpinner />
      </div>
    );
  }

  // Show error state when account info failed to load
  if (loadError) {
    return (
      <LoginFrame>
        <div className="mt-[24px] flex w-full max-w-[320px] flex-col items-center gap-[16px] rounded-[10px] border border-destructive/20 bg-destructive/5 p-[20px]">
          <div className="flex items-center gap-[8px] text-destructive">
            <AlertCircle className="size-[18px] shrink-0" />
            <span className="text-[14px] font-medium">
              {t('common.loginLoadError')}
            </span>
          </div>
          <p className="text-center text-[14px] leading-relaxed text-muted-foreground">
            {t('common.loginLoadErrorDesc')}
          </p>
          <code className="block max-w-full overflow-x-auto break-all rounded-[6px] bg-muted px-[12px] py-[8px] text-center text-[12px] text-muted-foreground">
            {loadError}
          </code>
          <button
            type="button"
            onClick={handleRetry}
            disabled={retrying}
            className={cn(
              METHOD_BUTTON_CLASS,
              'h-[40px] border border-border bg-background text-foreground hover:bg-muted',
            )}
          >
            {retrying ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <RefreshCw className="size-4" />
            )}
            {t('common.retry')}
          </button>
        </div>
      </LoginFrame>
    );
  }

  return (
    <LoginFrame>
      <div className="mt-[24px] flex w-full max-w-[320px] flex-col">
        {/* Second-factor challenge: shown once the password has been accepted. */}
        {totpStep ? (
          <form onSubmit={handleTotpSubmit} className="flex flex-col">
            <div className="flex items-start gap-[8px]">
              <ShieldCheck className="mt-[2px] size-[18px] shrink-0 text-primary" />
              <div className="min-w-0">
                <p className="text-[14px] font-medium text-foreground">
                  {t('common.totpChallengeTitle')}
                </p>
                <p className="mt-[2px] text-[12px] text-muted-foreground">
                  {useRecoveryCode
                    ? t('common.totpUseRecoveryCode')
                    : t('common.totpChallengeDesc')}
                </p>
              </div>
            </div>

            <div
              className={cn(
                'mt-[16px]',
                FIELD_CLASS,
                fieldBorder(false, !!totpCode),
              )}
            >
              {useRecoveryCode ? (
                <KeyRound className="size-[18px] shrink-0 text-muted-foreground" />
              ) : (
                <ShieldCheck className="size-[18px] shrink-0 text-muted-foreground" />
              )}
              <input
                autoFocus
                inputMode={useRecoveryCode ? 'text' : 'numeric'}
                autoComplete="one-time-code"
                spellCheck={false}
                placeholder={
                  useRecoveryCode
                    ? t('common.enterRecoveryCode')
                    : t('common.enterTotpCode')
                }
                className={cn(
                  FIELD_INPUT_CLASS,
                  useRecoveryCode ? 'font-mono' : 'tracking-widest',
                )}
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value)}
              />
            </div>

            <button
              type="submit"
              className={SUBMIT_CLASS}
              disabled={totpLoading || !totpCode.trim()}
            >
              {totpLoading && <Loader2 className="size-4 animate-spin" />}
              {t('common.verify')}
            </button>

            <div className="mt-[16px] flex items-center justify-between gap-[12px] text-[12px]">
              <button
                type="button"
                className="text-foreground underline-offset-4 hover:underline"
                onClick={() => {
                  setUseRecoveryCode((prev) => !prev);
                  setTotpCode('');
                }}
              >
                {useRecoveryCode
                  ? t('common.useTotpCode')
                  : t('common.useRecoveryCode')}
              </button>
              <button
                type="button"
                className="flex items-center gap-[4px] text-muted-foreground transition-colors hover:text-foreground"
                onClick={handleBackToPassword}
              >
                <ArrowLeft className="size-3" />
                {t('common.back')}
              </button>
            </div>
          </form>
        ) : (
          <>
            {/* Password login remains available to every account with a password. */}
            {showLocalLogin && (
              <Form {...form}>
                <form
                  className="flex flex-col"
                  onSubmit={form.handleSubmit(onSubmit)}
                >
                  <FormField
                    control={form.control}
                    name="email"
                    render={({ field, fieldState }) => (
                      <FormItem className="gap-[6px]">
                        <div
                          className={cn(
                            FIELD_CLASS,
                            fieldBorder(!!fieldState.error, !!field.value),
                          )}
                        >
                          <FormControl>
                            <input
                              autoComplete="username"
                              placeholder={t(
                                'workbench.login.accountPlaceholder',
                              )}
                              aria-label={t('workbench.login.account')}
                              className={FIELD_INPUT_CLASS}
                              {...field}
                            />
                          </FormControl>
                          {field.value && (
                            <button
                              type="button"
                              aria-label={t('common.clear')}
                              onClick={() => {
                                form.setValue('email', '');
                                form.clearErrors('email');
                              }}
                              className={FIELD_BUTTON_CLASS}
                            >
                              <CircleX className="size-[18px]" />
                            </button>
                          )}
                        </div>
                        <FormMessage className="text-[12px]" />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="password"
                    render={({ field, fieldState }) => (
                      <FormItem className="mt-[24px] gap-[6px]">
                        <div
                          className={cn(
                            FIELD_CLASS,
                            fieldBorder(!!fieldState.error, !!field.value),
                          )}
                        >
                          <FormControl>
                            <input
                              type={showPassword ? 'text' : 'password'}
                              autoComplete="current-password"
                              placeholder={t('common.enterPassword')}
                              aria-label={t('common.password')}
                              className={FIELD_INPUT_CLASS}
                              {...field}
                            />
                          </FormControl>
                          <button
                            type="button"
                            aria-label={
                              showPassword
                                ? t('common.hidePassword')
                                : t('common.showPassword')
                            }
                            onClick={() => setShowPassword((prev) => !prev)}
                            className={FIELD_BUTTON_CLASS}
                          >
                            {showPassword ? (
                              <Eye className="size-[18px]" />
                            ) : (
                              <EyeOff className="size-[18px]" />
                            )}
                          </button>
                        </div>
                        <FormMessage className="text-[12px]" />
                      </FormItem>
                    )}
                  />

                  <Link
                    to="/reset-password"
                    className="mt-[8px] self-end text-[13px] text-muted-foreground transition-colors hover:text-foreground"
                  >
                    {t('common.forgotPassword')}
                  </Link>

                  <button
                    type="submit"
                    disabled={form.formState.isSubmitting}
                    className={SUBMIT_CLASS}
                  >
                    {form.formState.isSubmitting && (
                      <Loader2 className="size-4 animate-spin" />
                    )}
                    {t('common.loginWithPassword')}
                  </button>
                </form>
              </Form>
            )}

            {/* Divider - only show if both login methods are available */}
            {(showSpaceLogin || showPasskeyLogin) && showLocalLogin && (
              <div className="relative my-[24px]">
                <div className="absolute inset-0 flex items-center">
                  <span className="w-full border-t border-border" />
                </div>
                <div className="relative flex justify-center text-[12px]">
                  <span className="bg-background px-[8px] text-muted-foreground">
                    {t('common.or')}
                  </span>
                </div>
              </div>
            )}

            {/* Space and passkey login are per-account capabilities. */}
            {(showSpaceLogin || showPasskeyLogin) && (
              <div className="flex flex-col gap-[12px]">
                {showSpaceLogin && (
                  <button
                    type="button"
                    onClick={handleSpaceLoginClick}
                    disabled={spaceLoading}
                    className={cn(
                      METHOD_BUTTON_CLASS,
                      // The only way in when password login is off.
                      showLocalLogin
                        ? 'border border-border bg-background text-foreground hover:bg-muted'
                        : 'bg-primary text-primary-foreground hover:bg-primary/90',
                    )}
                  >
                    {spaceLoading ? (
                      <Loader2 className="size-4 animate-spin" />
                    ) : (
                      <Layers className="size-4" />
                    )}
                    {t('common.loginWithSpace')}
                  </button>
                )}
                {showPasskeyLogin && (
                  <button
                    type="button"
                    onClick={handlePasskeyLogin}
                    disabled={passkeyLoading}
                    className={cn(
                      METHOD_BUTTON_CLASS,
                      'border border-border bg-background text-foreground hover:bg-muted',
                    )}
                  >
                    {passkeyLoading ? (
                      <Loader2 className="size-4 animate-spin" />
                    ) : (
                      <Fingerprint className="size-4" />
                    )}
                    {t('common.loginWithPasskey')}
                  </button>
                )}
              </div>
            )}

            <p className="mt-[24px] text-center text-[12px] leading-[18px] text-muted-foreground">
              {t('common.agreementNotice')}{' '}
              <a
                href="https://langbot.app/terms"
                target="_blank"
                rel="noopener noreferrer"
                className={NOTICE_LINK_CLASS}
              >
                {t('common.termsOfService')}
              </a>
              {'、'}
              <a
                href="https://langbot.app/privacy"
                target="_blank"
                rel="noopener noreferrer"
                className={NOTICE_LINK_CLASS}
              >
                {t('common.privacyPolicy')}
              </a>{' '}
              {t('common.and')}{' '}
              <a
                href={t('common.dataCollectionPolicyUrl')}
                target="_blank"
                rel="noopener noreferrer"
                className={NOTICE_LINK_CLASS}
              >
                {t('common.dataCollectionPolicy')}
              </a>
            </p>
          </>
        )}
      </div>
    </LoginFrame>
  );
}

import { useState, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '@/contexts/AuthContext';
import { backend as supabase } from '@/services/api';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useNavigate, Link, useSearchParams } from 'react-router-dom';
import { toast } from '@/hooks/use-toast';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Building2, Mail, Server } from 'lucide-react';
import { InputOTP, InputOTPGroup, InputOTPSlot } from '@/components/ui/input-otp';
import { PasswordStrengthIndicator } from '@/components/PasswordStrengthIndicator';
import { validatePassword, DEFAULT_PASSWORD_POLICY, PasswordPolicy } from '@/utils/passwordValidation';
import { MfaVerificationDialog } from '@/components/MfaVerificationDialog';
import { LdapLoginForm } from '@/components/ldap/LdapLoginForm';
import { getProviderLabel, isOidcProvider } from '@/lib/idp/providerDefaults';
import { normalizeLoginEmail } from '@/utils/authProjectLoadGate';

function splitFullName(fullName: string): { first_name: string; last_name: string } {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { first_name: '', last_name: '' };
  if (parts.length === 1) return { first_name: parts[0], last_name: parts[0] };
  return { first_name: parts[0], last_name: parts.slice(1).join(' ') };
}

/** Temporarily hide Google SSO on Auth (sign-in + sign-up). Flip to true to restore. */
const ENABLE_GOOGLE_AUTH = false;

/** After sign-in, land on the marketing home (username in SiteHeader) unless returnTo is set. */
const DEFAULT_POST_AUTH_PATH = '/';

const Auth = () => {
  const { t } = useTranslation();
  const [searchParams] = useSearchParams();
  const initialMode = searchParams.get('mode') === 'signup' ? 'signup' : 'signin';
  const [activeTab, setActiveTab] = useState(initialMode);
  const { signIn, signInWithGoogle, registerOrganization, requestSignInOtp, verifySignInOtp, isLoading, user, pendingMfa, completeMfaVerification } = useAuth();
  const navigate = useNavigate();
  const returnTo = searchParams.get('returnTo');
  const postAuthPath = returnTo || DEFAULT_POST_AUTH_PATH;
  // Skip auto-redirect when returning from email verification (or during post-signup).
  const skipAuthRedirectRef = useRef(
    typeof window !== 'undefined'
      && new URLSearchParams(window.location.search).get('verified') === '1',
  );

  // Password policy state
  const [passwordPolicy, setPasswordPolicy] = useState<PasswordPolicy>(DEFAULT_PASSWORD_POLICY);

  // IdP / LDAP state
  const [showLdapLogin, setShowLdapLogin] = useState(false);
  const [ldapDomain, setLdapDomain] = useState('');
  const [ldapEnabled, setLdapEnabled] = useState(false);
  const [providerType, setProviderType] = useState<string>('ldap');
  const [autoRedirectedFor, setAutoRedirectedFor] = useState<string>('');
  const [organizationId, setOrganizationId] = useState<string | null>(null);
  const [oidcLoading, setOidcLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [prefetchedAuthUrl, setPrefetchedAuthUrl] = useState<string | null>(null);

  // Two-step email-first sign-in flow (+ optional email OTP)
  const [signinStep, setSigninStep] = useState<'email' | 'method' | 'otp'>('email');
  const [lookupLoading, setLookupLoading] = useState(false);
  const [usePasswordInstead, setUsePasswordInstead] = useState(false);
  const [signinOtpCode, setSigninOtpCode] = useState('');
  const [signinOtpSending, setSigninOtpSending] = useState(false);
  const [signinOtpVerifying, setSigninOtpVerifying] = useState(false);

  // Redirect authenticated users (unless we just finished signup / email verification)
  useEffect(() => {
    if (user && !isLoading && !skipAuthRedirectRef.current) {
      navigate(postAuthPath, { replace: true });
    }
  }, [user, isLoading, navigate, postAuthPath]);

  // Check if LDAP is available for the entered email domain
  const checkLdapAvailability = async (email: string) => {
    const domain = email.split('@')[1]?.trim().toLowerCase();
    if (!domain) {
      setLdapEnabled(false);
      setLdapDomain('');
      setProviderType('ldap');
      return;
    }

    try {
      const { data, error } = await supabase.functions.invoke('ldap-authenticate', {
        body: {
          mode: 'lookup',
          email,
          domain,
        },
      });

      if (error) throw error;

      const hasProvider = !!data?.hasProvider;
      setLdapEnabled(hasProvider);
      setLdapDomain(hasProvider ? (data?.organizationDomain || domain) : '');
      const detectedType = hasProvider ? (data?.providerType || 'ldap') : 'ldap';
      setProviderType(detectedType);
      setOrganizationId(hasProvider ? (data?.organizationId || null) : null);

      // Prefetch the OIDC authorization URL in the background so clicking
      // "Continue with Microsoft" redirects instantly (no extra roundtrip).
      if (hasProvider && isOidcProvider(detectedType) && data?.organizationId) {
        prefetchAuthorizationUrl(data.organizationId, email);
      } else {
        setPrefetchedAuthUrl(null);
      }
    } catch (e) {
      console.error('Error checking LDAP availability:', e);
      setLdapEnabled(false);
      setLdapDomain('');
      setProviderType('ldap');
      setOrganizationId(null);
      setPrefetchedAuthUrl(null);
    }
  };

  // Warm up the IdP authorization URL while the user is on the method step.
  const prefetchAuthorizationUrl = async (orgId: string, email: string) => {
    try {
      // Preconnect to Microsoft to shave TLS/DNS time off the redirect.
      if (typeof document !== 'undefined') {
        const href = 'https://login.microsoftonline.com';
        if (!document.querySelector(`link[rel="preconnect"][href="${href}"]`)) {
          const link = document.createElement('link');
          link.rel = 'preconnect';
          link.href = href;
          link.crossOrigin = '';
          document.head.appendChild(link);
        }
      }
      const { data, error } = await supabase.functions.invoke('ldap-authenticate', {
        body: {
          organizationId: orgId,
          mode: 'authorize',
          loginHint: email || undefined,
        },
      });
      if (!error && data?.authorizationUrl) {
        setPrefetchedAuthUrl(data.authorizationUrl);
      }
    } catch (e) {
      console.warn('Authorization URL prefetch failed:', e);
    }
  };

  const handleOidcContinue = async () => {
    if (!organizationId) return;
    setOidcLoading(true);
    try {
      // Fast path: if we already prefetched the authorization URL during
      // the lookup step, redirect immediately — no extra roundtrip.
      const fastUrl = prefetchedAuthUrl;
      if (fastUrl) {
        redirectToAuthUrl(fastUrl);
        return;
      }
      const { data, error } = await supabase.functions.invoke('ldap-authenticate', {
        body: {
          organizationId,
          mode: 'authorize',
          loginHint: signInData.email || undefined,
        },
      });
      if (error) throw error;
      if (data?.authorizationUrl) {
        redirectToAuthUrl(data.authorizationUrl);
        return;
      }
      toast({
        title: 'Sign-in failed',
        description: data?.message || 'Could not start sign-in flow',
        variant: 'destructive',
      });
    } catch (err: any) {
      toast({
        title: 'Sign-in failed',
        description: err.message || 'Could not start sign-in flow',
        variant: 'destructive',
      });
    } finally {
      setOidcLoading(false);
    }
  };

  const redirectToAuthUrl = (authorizationUrl: string) => {
    // Break out of the Lovable preview iframe — Microsoft / Google refuse
    // to render inside iframes (X-Frame-Options: DENY).
    const inIframe = (() => {
      try { return window.self !== window.top; } catch { return true; }
    })();
    if (inIframe) {
      const opened = window.open(authorizationUrl, '_top');
      if (!opened) {
        window.open(authorizationUrl, '_blank', 'noopener,noreferrer');
      }
    } else {
      window.location.assign(authorizationUrl);
    }
  };

  // Sign in form state
  const [signInData, setSignInData] = useState({
    email: searchParams.get('email') || '',
    password: ''
  });

  // Sign up form state (creates organization + admin account only after OTP verify)
  const [signUpData, setSignUpData] = useState({
    organization_name: '',
    full_name: '',
    email: '',
    password: '',
    confirm_password: '',
  });
  const [signupStep, setSignupStep] = useState<'form' | 'otp'>('form');
  const [pendingVerifyEmail, setPendingVerifyEmail] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [otpVerifying, setOtpVerifying] = useState(false);
  const [otpResending, setOtpResending] = useState(false);
  const [signupSubmitting, setSignupSubmitting] = useState(false);
  const [signupFieldErrors, setSignupFieldErrors] = useState<{
    organization_name?: string;
    email?: string;
  }>({});
  const [signupAvailabilityChecking, setSignupAvailabilityChecking] = useState(false);

  // Keep tab in sync when landing links use ?mode=signup
  useEffect(() => {
    const mode = searchParams.get('mode');
    if (mode === 'signup') setActiveTab('signup');
    if (mode === 'signin') setActiveTab('signin');
  }, [searchParams]);

  // After verify-signup redirects here, stay on sign-in (no auto AI Builder).
  useEffect(() => {
    const verified = searchParams.get('verified') === '1';
    if (!verified) return;

    skipAuthRedirectRef.current = true;
    const verifiedEmail = searchParams.get('email') || '';
    toast({
      title: 'Email verified',
      description: 'Please sign in with your email and password to continue.',
    });
    setActiveTab('signin');
    setSigninStep('email');
    if (verifiedEmail) {
      setSignInData((prev) => ({ ...prev, email: verifiedEmail }));
    }
    navigate(
      verifiedEmail
        ? `/auth?mode=signin&email=${encodeURIComponent(verifiedEmail)}`
        : '/auth?mode=signin',
      { replace: true },
    );
  }, [searchParams, navigate]);

  const handleEmailNext = async (e: React.FormEvent) => {
    e.preventDefault();
    const email = normalizeLoginEmail(signInData.email);
    if (!email) return;
    setSignInData((prev) => ({ ...prev, email }));
    setLookupLoading(true);
    try {
      await checkLdapAvailability(email);
    } finally {
      setLookupLoading(false);
      setSigninStep('method');
    }
  };

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    const email = normalizeLoginEmail(signInData.email);
    if (email !== signInData.email) {
      setSignInData((prev) => ({ ...prev, email }));
    }
    const result = await signIn(email, signInData.password);
    if (result.error) {
      toast({
        title: "Sign in failed",
        description: result.error.message || "Invalid email or password. Please try again.",
        variant: "destructive",
      });
    } else if (result.requiresMfa) {
      // MFA is required - dialog will be shown via pendingMfa state
      toast({
        title: "Verification Required",
        description: "Please enter the verification code sent to your email.",
      });
    } else {
      toast({
        title: "Welcome back!",
        description: "You have been successfully signed in.",
      });
      navigate(postAuthPath, { replace: true });
    }
  };

  const handleRequestSignInOtp = async () => {
    const email = normalizeLoginEmail(signInData.email);
    if (email && email !== signInData.email) {
      setSignInData((prev) => ({ ...prev, email }));
    }
    if (!email) {
      toast({
        title: 'Email required',
        description: 'Enter your email first.',
        variant: 'destructive',
      });
      return;
    }

    setSigninOtpSending(true);
    try {
      const result = await requestSignInOtp(email);
      if (result.error) {
        toast({
          title: 'Could not send code',
          description: result.error.message || 'Please try again.',
          variant: 'destructive',
        });
        return;
      }
      setSigninOtpCode('');
      setSigninStep('otp');
      toast({
        title: 'Check your email',
        description: result.message || `We sent a sign-in code to ${email}.`,
      });
    } finally {
      setSigninOtpSending(false);
    }
  };

  const handleVerifySignInOtp = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const code = signinOtpCode.trim();
    if (!/^\d{6}$/.test(code)) {
      toast({
        title: 'Invalid code',
        description: 'Please enter the 6-digit code from your email.',
        variant: 'destructive',
      });
      return;
    }

    setSigninOtpVerifying(true);
    try {
      const result = await verifySignInOtp(signInData.email, code);
      if (result.error) {
        toast({
          title: 'Sign in failed',
          description: result.error.message || 'Incorrect or expired code.',
          variant: 'destructive',
        });
        return;
      }
      toast({
        title: 'Welcome back!',
        description: 'You have been successfully signed in.',
      });
      navigate(postAuthPath, { replace: true });
    } finally {
      setSigninOtpVerifying(false);
    }
  };

  const handleMfaVerified = async () => {
    await completeMfaVerification();
    toast({
      title: "Welcome back!",
      description: "You have been successfully signed in.",
    });
    navigate(postAuthPath, { replace: true });
  };

  const handleMfaCancel = () => {
    // Clear pending MFA and sign out
    supabase.auth.signOut();
    toast({
      title: "Sign in cancelled",
      description: "MFA verification was cancelled.",
    });
  };

  const handleGoogleAuth = async () => {
    setGoogleLoading(true);
    const { error } = await signInWithGoogle();
    if (error) {
      toast({
        title: 'Google sign-in failed',
        description: error.message || 'Could not continue with Google. Please try again.',
        variant: 'destructive',
      });
      setGoogleLoading(false);
    }
  };

  const GoogleAuthButton = ({ label }: { label: string }) => (
    <Button
      type="button"
      variant="outline"
      className="w-full gap-2 border-border bg-background hover:bg-muted"
      disabled={googleLoading || isLoading}
      onClick={() => void handleGoogleAuth()}
    >
      <span className="flex size-5 items-center justify-center rounded-full border border-border text-xs font-bold text-foreground" aria-hidden="true">
        G
      </span>
      {googleLoading ? 'Redirecting to Google…' : label}
    </Button>
  );

  const checkSignupAvailability = async (opts?: {
    email?: string;
    organization_name?: string;
  }): Promise<boolean> => {
    const email = (opts?.email ?? signUpData.email).trim().toLowerCase();
    const organization_name = (opts?.organization_name ?? signUpData.organization_name).trim();

    if (!email && !organization_name) return true;

    setSignupAvailabilityChecking(true);
    try {
      const { data, error } = await supabase.functions.invoke('check-signup-availability', {
        body: { email: email || undefined, organization_name: organization_name || undefined },
      });

      const payload = (data || {}) as {
        success?: boolean;
        available?: boolean;
        emailAvailable?: boolean;
        organizationAvailable?: boolean;
        emailError?: string | null;
        organizationError?: string | null;
        error?: string | null;
      };

      if (error && !payload.success) {
        // Don't block signup on transient check failures; server will re-validate on submit.
        return true;
      }

      setSignupFieldErrors((prev) => ({
        ...prev,
        ...(organization_name
          ? {
              organization_name: payload.organizationAvailable === false
                ? (payload.organizationError || 'Organization name is already taken.')
                : undefined,
            }
          : {}),
        ...(email
          ? {
              email: payload.emailAvailable === false
                ? (payload.emailError || 'This email is already registered.')
                : undefined,
            }
          : {}),
      }));

      return payload.available !== false;
    } catch {
      return true;
    } finally {
      setSignupAvailabilityChecking(false);
    }
  };

  const handleSignUp = async (e: React.FormEvent) => {
    e.preventDefault();

    if (signUpData.password !== signUpData.confirm_password) {
      toast({
        title: 'Passwords do not match',
        description: 'Please make sure password and confirm password are the same.',
        variant: 'destructive',
      });
      return;
    }

    const validation = validatePassword(signUpData.password, passwordPolicy);
    if (!validation.isValid) {
      toast({
        title: 'Password does not meet requirements',
        description: validation.errors[0],
        variant: 'destructive',
      });
      return;
    }

    const { first_name, last_name } = splitFullName(signUpData.full_name);
    if (!first_name) {
      toast({
        title: 'Full name required',
        description: 'Please enter your full name.',
        variant: 'destructive',
      });
      return;
    }

    const available = await checkSignupAvailability({
      email: signUpData.email,
      organization_name: signUpData.organization_name,
    });
    if (!available) {
      toast({
        title: 'Sign up unavailable',
        description: 'Organization name or email is already in use. Please update and try again.',
        variant: 'destructive',
      });
      return;
    }

    setSignupSubmitting(true);
    try {
      const { error, needsEmailVerification } = await registerOrganization({
        name: signUpData.organization_name.trim(),
        admin_email: signUpData.email.trim(),
        admin_password: signUpData.password,
        admin_first_name: first_name,
        admin_last_name: last_name,
      });

      if (error) {
        const message = error.message || 'Failed to send verification code. Please try again.';
        const lower = message.toLowerCase();
        if (lower.includes('organization') && lower.includes('already')) {
          setSignupFieldErrors((prev) => ({ ...prev, organization_name: message }));
        }
        if (lower.includes('account already exists') || lower.includes('already exists for')) {
          setSignupFieldErrors((prev) => ({ ...prev, email: message }));
        }
        toast({
          title: 'Could not send verification code',
          description: message,
          variant: 'destructive',
        });
        return;
      }

      const signedUpEmail = signUpData.email.trim().toLowerCase();

      // Hold account creation until OTP is verified — show code entry step.
      skipAuthRedirectRef.current = true;
      setPendingVerifyEmail(signedUpEmail);
      setOtpCode('');
      setSignupStep('otp');
      setSignupFieldErrors({});
      toast({
        title: 'Check your email',
        description: needsEmailVerification
          ? `We sent a 6-digit code to ${signedUpEmail}. Enter it below to create your account.`
          : `Enter the 6-digit code sent to ${signedUpEmail} to create your account.`,
      });
    } finally {
      setSignupSubmitting(false);
    }
  };

  const handleVerifySignupOtp = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const code = otpCode.trim();
    if (!/^\d{6}$/.test(code)) {
      toast({
        title: 'Invalid code',
        description: 'Please enter the 6-digit code from your email.',
        variant: 'destructive',
      });
      return;
    }

    setOtpVerifying(true);
    try {
      const { data, error } = await supabase.functions.invoke('verify-signup', {
        body: { email: pendingVerifyEmail, otp: code },
      });

      const payload = (data || {}) as {
        success?: boolean;
        error?: string;
        message?: string;
        email?: string;
      };

      if (error) {
        toast({
          title: 'Verification failed',
          description: payload.error || payload.message || error.message || 'Could not verify the code. Please try again.',
          variant: 'destructive',
        });
        return;
      }

      if (!payload.success) {
        toast({
          title: 'Verification failed',
          description: payload.error || 'Incorrect or expired code.',
          variant: 'destructive',
        });
        return;
      }

      const verifiedEmail = payload.email || pendingVerifyEmail;
      toast({
        title: 'Account created',
        description: 'Your email is verified. Please sign in to continue.',
      });

      setSignUpData({
        organization_name: '',
        full_name: '',
        email: '',
        password: '',
        confirm_password: '',
      });
      setSignupStep('form');
      setOtpCode('');
      setPendingVerifyEmail('');
      skipAuthRedirectRef.current = true;
      setActiveTab('signin');
      setSignInData({ email: verifiedEmail, password: '' });
      setSigninStep('email');
      navigate(
        `/auth?mode=signin&verified=1&email=${encodeURIComponent(verifiedEmail)}`,
        { replace: true },
      );
    } catch (err) {
      toast({
        title: 'Verification failed',
        description: err instanceof Error ? err.message : 'Could not verify the code.',
        variant: 'destructive',
      });
    } finally {
      setOtpVerifying(false);
    }
  };

  const handleResendSignupOtp = async () => {
    if (!signUpData.email.trim() || !signUpData.password) {
      toast({
        title: 'Sign up again',
        description: 'Your signup details expired. Please fill the form again.',
        variant: 'destructive',
      });
      setSignupStep('form');
      return;
    }

    setOtpResending(true);
    try {
      const { first_name, last_name } = splitFullName(signUpData.full_name);
      const { error } = await registerOrganization({
        name: signUpData.organization_name.trim(),
        admin_email: signUpData.email.trim(),
        admin_password: signUpData.password,
        admin_first_name: first_name,
        admin_last_name: last_name,
      });
      if (error) {
        toast({
          title: 'Could not resend code',
          description: error.message || 'Please try again.',
          variant: 'destructive',
        });
        return;
      }
      setOtpCode('');
      toast({
        title: 'Code resent',
        description: `A new verification code was sent to ${pendingVerifyEmail || signUpData.email}.`,
      });
    } finally {
      setOtpResending(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-background to-secondary/20 p-4">
      <Card className="w-full max-w-2xl enterprise-card shadow-lg">
        <CardHeader className="text-center relative">
          <div className="flex items-center justify-center gap-2 mb-4">
            <div className="w-10 h-10 bg-primary rounded-lg flex items-center justify-center">
              <span className="text-primary-foreground font-semibold text-lg">T</span>
            </div>
            <span className="text-2xl font-semibold tracking-tight">{t('common.appName')}</span>
          </div>
          <CardTitle className="text-2xl font-semibold tracking-tight">
            {activeTab === 'signup'
              ? signupStep === 'otp'
                ? 'Verify your email'
                : t('auth.signUp')
              : signinStep === 'otp'
                ? 'Sign in with email code'
                : t('auth.signIn')}
          </CardTitle>
          <CardDescription className="leading-relaxed">
            {activeTab === 'signup'
              ? signupStep === 'otp'
                ? 'Enter the code we emailed you to create your account'
                : t('auth.signUpSubtitle')
              : signinStep === 'otp'
                ? 'Enter the one-time code we sent to your email'
                : t('auth.signInSubtitle')}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Tabs
            value={activeTab}
            onValueChange={(value) => {
              setActiveTab(value);
              if (value !== 'signup') {
                setSignupStep('form');
                setOtpCode('');
              }
              if (value !== 'signin') {
                setSigninStep('email');
                setSigninOtpCode('');
              }
            }}
            className="w-full"
          >
            <TabsList className="grid w-full grid-cols-2 h-auto gap-1">
              <TabsTrigger value="signin" className="text-sm px-3 py-2">{t('auth.signIn')}</TabsTrigger>
              <TabsTrigger value="signup" className="text-sm px-3 py-2">{t('auth.signUp')}</TabsTrigger>
            </TabsList>

            <TabsContent value="signin" className="space-y-4">
              {ENABLE_GOOGLE_AUTH && !showLdapLogin && signinStep === 'email' && (
                <>
                  <GoogleAuthButton label="Continue with Google" />
                  <div className="flex items-center gap-3" aria-hidden="true">
                    <div className="h-px flex-1 bg-border" />
                    <span className="text-xs uppercase text-muted-foreground">or use work email</span>
                    <div className="h-px flex-1 bg-border" />
                  </div>
                </>
              )}
              {showLdapLogin ? (
                <LdapLoginForm
                  organizationDomain={ldapDomain}
                  loginHint={signInData.email}
                  onSuccess={(user) => {
                    navigate(postAuthPath, { replace: true });
                  }}
                  onFallbackToLocal={() => setShowLdapLogin(false)}
                />
              ) : signinStep === 'email' ? (
                <form onSubmit={handleEmailNext} className="space-y-4">
                  <div className="space-y-2">
                    <Label htmlFor="signin-email">{t('auth.email')}</Label>
                    <Input
                      id="signin-email"
                      type="email"
                      placeholder="your.email@company.com"
                      value={signInData.email}
                      onChange={(e) =>
                        setSignInData({ ...signInData, email: e.target.value })
                      }
                      autoComplete="username"
                      autoFocus
                      required
                    />
                    <p className="text-xs text-muted-foreground">
                      Enter your work email to continue.
                    </p>
                  </div>
                  <Button type="submit" className="w-full" disabled={lookupLoading}>
                    {lookupLoading ? 'Checking…' : 'Next'}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    className="w-full"
                    disabled={signinOtpSending || !signInData.email.trim()}
                    onClick={() => void handleRequestSignInOtp()}
                  >
                    <Mail className="h-4 w-4 mr-2 text-module-email" />
                    {signinOtpSending ? 'Sending code…' : 'Email me a sign-in code'}
                  </Button>
                  <div className="text-center pt-2">
                    <Link to="/forgot-password" className="text-sm text-module-relationship hover:underline">
                      {t('auth.forgotPassword')}
                    </Link>
                  </div>
                </form>
              ) : signinStep === 'otp' ? (
                <form onSubmit={handleVerifySignInOtp} className="space-y-4">
                  <div className="space-y-2 text-center">
                    <Mail className="mx-auto h-8 w-8 text-module-email" />
                    <h3 className="text-lg font-semibold">Enter sign-in code</h3>
                    <p className="text-sm text-muted-foreground">
                      We sent a 6-digit code to{' '}
                      <span className="font-medium text-foreground">{signInData.email}</span>.
                    </p>
                  </div>
                  <div className="flex justify-center py-2">
                    <InputOTP
                      maxLength={6}
                      value={signinOtpCode}
                      onChange={setSigninOtpCode}
                      disabled={signinOtpVerifying}
                    >
                      <InputOTPGroup>
                        <InputOTPSlot index={0} />
                        <InputOTPSlot index={1} />
                        <InputOTPSlot index={2} />
                        <InputOTPSlot index={3} />
                        <InputOTPSlot index={4} />
                        <InputOTPSlot index={5} />
                      </InputOTPGroup>
                    </InputOTP>
                  </div>
                  <Button
                    type="submit"
                    className="w-full"
                    disabled={signinOtpVerifying || signinOtpCode.length !== 6}
                  >
                    {signinOtpVerifying ? 'Signing in…' : 'Verify & sign in'}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    className="w-full"
                    disabled={signinOtpSending || signinOtpVerifying}
                    onClick={() => void handleRequestSignInOtp()}
                  >
                    {signinOtpSending ? 'Sending…' : 'Resend code'}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    className="w-full"
                    disabled={signinOtpVerifying}
                    onClick={() => {
                      setSigninStep('method');
                      setSigninOtpCode('');
                      setUsePasswordInstead(true);
                    }}
                  >
                    Sign in with password instead
                  </Button>
                </form>
              ) : (
                <form onSubmit={handleSignIn} className="space-y-4">
                  <div className="space-y-2">
                    <Label>Signing in as</Label>
                    <div className="flex items-center justify-between rounded-md border bg-muted/40 px-3 py-2">
                      <span className="text-sm truncate">{signInData.email}</span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setSigninStep('email');
                          setSignInData({ ...signInData, password: '' });
                          setUsePasswordInstead(false);
                          setSigninOtpCode('');
                        }}
                      >
                        Change
                      </Button>
                    </div>
                  </div>

                  {ldapEnabled && isOidcProvider(providerType) && !usePasswordInstead ? (
                    <>
                    <Button
                      type="button"
                      className="w-full"
                      disabled={oidcLoading}
                      onClick={handleOidcContinue}
                    >
                      <Server className="h-4 w-4 mr-2" />
                      {oidcLoading
                        ? 'Redirecting…'
                        : `Continue with ${getProviderLabel(providerType)}`}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      className="w-full border-primary/40 text-primary hover:bg-primary/10 hover:text-primary font-medium"
                      onClick={() => setUsePasswordInstead(true)}
                    >
                      <Mail className="h-4 w-4 mr-2 text-module-email" />
                      Sign in with password instead
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      className="w-full"
                      disabled={signinOtpSending}
                      onClick={() => void handleRequestSignInOtp()}
                    >
                      <Mail className="h-4 w-4 mr-2 text-module-email" />
                      {signinOtpSending ? 'Sending code…' : 'Sign in with email code'}
                    </Button>
                    </>
                  ) : ldapEnabled && !usePasswordInstead ? (
                    <>
                    <Button
                      type="button"
                      className="w-full"
                      onClick={() => setShowLdapLogin(true)}
                    >
                      <Server className="h-4 w-4 mr-2" />
                      Sign in with LDAP / Active Directory
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      className="w-full border-primary/40 text-primary hover:bg-primary/10 hover:text-primary font-medium"
                      onClick={() => setUsePasswordInstead(true)}
                    >
                      <Mail className="h-4 w-4 mr-2 text-module-email" />
                      Sign in with password instead
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      className="w-full"
                      disabled={signinOtpSending}
                      onClick={() => void handleRequestSignInOtp()}
                    >
                      <Mail className="h-4 w-4 mr-2 text-module-email" />
                      {signinOtpSending ? 'Sending code…' : 'Sign in with email code'}
                    </Button>
                    </>
                  ) : (
                    <>
                      <div className="space-y-2">
                        <Label htmlFor="signin-password">{t('auth.password')}</Label>
                        <Input
                          id="signin-password"
                          type="password"
                          value={signInData.password}
                          onChange={(e) =>
                            setSignInData({ ...signInData, password: e.target.value })
                          }
                          autoComplete="current-password"
                          autoFocus
                          required
                        />
                      </div>
                      <Button type="submit" className="w-full" disabled={isLoading}>
                        {isLoading ? t('auth.signingIn') : t('auth.signIn')}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        className="w-full"
                        disabled={signinOtpSending || isLoading}
                        onClick={() => void handleRequestSignInOtp()}
                      >
                        <Mail className="h-4 w-4 mr-2 text-module-email" />
                        {signinOtpSending ? 'Sending code…' : 'Sign in with email code'}
                      </Button>
                      {ldapEnabled && (
                        <Button
                          type="button"
                          variant="link"
                          size="sm"
                          className="w-full"
                          onClick={() => setUsePasswordInstead(false)}
                        >
                          Back to {isOidcProvider(providerType) ? getProviderLabel(providerType) : 'SSO'} sign-in
                        </Button>
                      )}
                    </>
                  )}

                  <div className="text-center pt-2">
                    <Link to="/forgot-password" className="text-sm text-module-relationship hover:underline">
                      {t('auth.forgotPassword')}
                    </Link>
                  </div>
                </form>
              )}
            </TabsContent>

            <TabsContent value="signup" className="space-y-4">
              {signupStep === 'otp' ? (
                <form onSubmit={handleVerifySignupOtp} className="space-y-4">
                  <div className="space-y-2 text-center">
                    <Mail className="mx-auto h-8 w-8 text-module-email" />
                    <h3 className="text-lg font-semibold">Enter verification code</h3>
                    <p className="text-sm text-muted-foreground">
                      We sent a 6-digit code to{' '}
                      <span className="font-medium text-foreground">{pendingVerifyEmail}</span>.
                      Your account is created only after this code is verified.
                    </p>
                  </div>
                  <div className="flex justify-center py-2">
                    <InputOTP
                      maxLength={6}
                      value={otpCode}
                      onChange={setOtpCode}
                      disabled={otpVerifying}
                    >
                      <InputOTPGroup>
                        <InputOTPSlot index={0} />
                        <InputOTPSlot index={1} />
                        <InputOTPSlot index={2} />
                        <InputOTPSlot index={3} />
                        <InputOTPSlot index={4} />
                        <InputOTPSlot index={5} />
                      </InputOTPGroup>
                    </InputOTP>
                  </div>
                  <Button
                    type="submit"
                    className="w-full"
                    disabled={otpVerifying || otpCode.length !== 6}
                  >
                    {otpVerifying ? 'Creating account…' : 'Verify & create account'}
                  </Button>
                  <div className="flex flex-col gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      className="w-full"
                      disabled={otpResending || otpVerifying}
                      onClick={() => void handleResendSignupOtp()}
                    >
                      {otpResending ? 'Sending…' : 'Resend code'}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      className="w-full"
                      disabled={otpVerifying}
                      onClick={() => {
                        setSignupStep('form');
                        setOtpCode('');
                        setPendingVerifyEmail('');
                      }}
                    >
                      Back to sign up
                    </Button>
                  </div>
                </form>
              ) : (
                <>
                  {ENABLE_GOOGLE_AUTH && (
                    <>
                      <GoogleAuthButton label="Sign up with Google" />
                      <div className="flex items-center gap-3" aria-hidden="true">
                        <div className="h-px flex-1 bg-border" />
                        <span className="text-xs uppercase text-muted-foreground">or create with email</span>
                        <div className="h-px flex-1 bg-border" />
                      </div>
                    </>
                  )}
                  <div className="flex items-center gap-2 mb-4 text-sm text-muted-foreground">
                    <Building2 className="h-4 w-4" />
                    {t('auth.signUpIntro')}
                  </div>
                  <form onSubmit={handleSignUp} className="space-y-4">
                    <div className="space-y-2">
                      <Label htmlFor="signup-org-name">{t('auth.organizationName')}</Label>
                      <Input
                        id="signup-org-name"
                        placeholder="Acme Corp"
                        value={signUpData.organization_name}
                        onChange={(e) => {
                          setSignUpData({ ...signUpData, organization_name: e.target.value });
                          if (signupFieldErrors.organization_name) {
                            setSignupFieldErrors((prev) => ({ ...prev, organization_name: undefined }));
                          }
                        }}
                        onBlur={() => {
                          if (signUpData.organization_name.trim()) {
                            void checkSignupAvailability({
                              organization_name: signUpData.organization_name,
                            });
                          }
                        }}
                        aria-invalid={!!signupFieldErrors.organization_name}
                        required
                      />
                      {signupFieldErrors.organization_name && (
                        <p className="text-xs text-destructive">{signupFieldErrors.organization_name}</p>
                      )}
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="signup-full-name">{t('auth.fullName')}</Label>
                      <Input
                        id="signup-full-name"
                        placeholder="Jane Smith"
                        value={signUpData.full_name}
                        onChange={(e) => setSignUpData({ ...signUpData, full_name: e.target.value })}
                        required
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="signup-email">{t('auth.email')}</Label>
                      <Input
                        id="signup-email"
                        type="email"
                        placeholder="jane@acmecorp.com"
                        value={signUpData.email}
                        onChange={(e) => {
                          setSignUpData({ ...signUpData, email: e.target.value });
                          if (signupFieldErrors.email) {
                            setSignupFieldErrors((prev) => ({ ...prev, email: undefined }));
                          }
                        }}
                        onBlur={() => {
                          if (signUpData.email.trim()) {
                            void checkSignupAvailability({ email: signUpData.email });
                          }
                        }}
                        aria-invalid={!!signupFieldErrors.email}
                        required
                      />
                      {signupFieldErrors.email && (
                        <p className="text-xs text-destructive">{signupFieldErrors.email}</p>
                      )}
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="signup-password">{t('auth.password')}</Label>
                      <Input
                        id="signup-password"
                        type="password"
                        value={signUpData.password}
                        onChange={(e) => setSignUpData({ ...signUpData, password: e.target.value })}
                        required
                      />
                      {signUpData.password && (
                        <PasswordStrengthIndicator
                          password={signUpData.password}
                          policy={passwordPolicy}
                        />
                      )}
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="signup-confirm-password">{t('auth.confirmPassword')}</Label>
                      <Input
                        id="signup-confirm-password"
                        type="password"
                        value={signUpData.confirm_password}
                        onChange={(e) => setSignUpData({ ...signUpData, confirm_password: e.target.value })}
                        required
                      />
                    </div>
                    <Button
                      type="submit"
                      className="w-full"
                      disabled={
                        signupSubmitting ||
                        signupAvailabilityChecking ||
                        !!signupFieldErrors.email ||
                        !!signupFieldErrors.organization_name
                      }
                    >
                      {signupSubmitting
                        ? 'Sending code…'
                        : signupAvailabilityChecking
                          ? 'Checking…'
                          : 'Continue'}
                    </Button>
                    <p className="text-xs text-center text-muted-foreground">
                      We’ll email a one-time code. Your account is created only after you verify it.
                    </p>
                  </form>
                </>
              )}
            </TabsContent>
          </Tabs>

          <div className="mt-6 text-center">
            <Link to="/" className="text-sm text-module-relationship hover:underline">
              Back to home
            </Link>
          </div>
        </CardContent>
      </Card>

      {/* MFA Verification Dialog */}
      {pendingMfa && (
        <MfaVerificationDialog
          open={!!pendingMfa}
          email={pendingMfa.email}
          userId={pendingMfa.userId}
          onVerified={handleMfaVerified}
          onCancel={handleMfaCancel}
        />
      )}
    </div>
  );
};

export default Auth;

import React, { useState, useEffect } from 'react';
import { X, KeyRound, Eye, EyeOff, CheckCircle2, AlertCircle, Loader2 } from 'lucide-react';
import { getSupabase } from '../../supabase';
import { stripAuthRecoveryParamsFromUrl } from '../../utils/authRecoveryUtils';

interface PasswordRecoveryModalProps {
  isOpen: boolean;
  tokenHash?: string | null;
  initialError?: string | null;
  onClose: () => void;
  onSuccess?: () => void;
  triggerNotification?: (msg: string) => void;
}

export const PasswordRecoveryModal: React.FC<PasswordRecoveryModalProps> = ({
  isOpen,
  tokenHash = null,
  initialError = null,
  onClose,
  onSuccess,
  triggerNotification,
}) => {
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [isCheckingSession, setIsCheckingSession] = useState(false);
  const [hasRecoverySession, setHasRecoverySession] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(initialError);
  const [succeeded, setSucceeded] = useState(false);
  const verifiedTokenHashRef = React.useRef<string | null>(null);

  const stripRecoveryParams = () => {
    if (typeof window === 'undefined') return;
    const cleanPath = stripAuthRecoveryParamsFromUrl(window.location.href);
    try {
      window.history.replaceState({}, document.title, cleanPath);
    } catch {
      // ignore history errors in restricted frames
    }
  };

  useEffect(() => {
    if (!isOpen) {
      setNewPassword('');
      setConfirmPassword('');
      setError(null);
      setSucceeded(false);
      setHasRecoverySession(false);
      verifiedTokenHashRef.current = null;
      return;
    }

    if (initialError) {
      setError(initialError);
      setHasRecoverySession(false);
      setIsCheckingSession(false);
      stripRecoveryParams();
      return;
    }

    let cancelled = false;
    setError(null);
    setSucceeded(false);
    setIsCheckingSession(true);

    const verifySession = async () => {
      const sb = getSupabase();
      if (!sb?.auth) {
        if (!cancelled) {
          setError('Authentication service is unavailable right now. Please try again.');
          setIsCheckingSession(false);
        }
        return;
      }

      // 1. Cross-browser / cross-device recovery link (`?token_hash=...&type=recovery`)
      //    Works from Gmail app -> Chrome/Safari/APK without PKCE `code_verifier`.
      if (tokenHash) {
        if (verifiedTokenHashRef.current === tokenHash) {
          try {
            const { data } = await sb.auth.getSession();
            if (data?.session?.user?.id && data?.session?.access_token && !cancelled) {
              setHasRecoverySession(true);
              setIsCheckingSession(false);
              return;
            }
          } catch {
            // fall through to standard check
          }
        } else {
          verifiedTokenHashRef.current = tokenHash;
          try {
            const { data: otpData, error: otpErr } = await sb.auth.verifyOtp({
              token_hash: tokenHash,
              type: 'recovery',
            });
            stripRecoveryParams();
            if (otpErr) {
              if (!cancelled) {
                setHasRecoverySession(false);
                setError(
                  otpErr.message?.toLowerCase().includes('expired')
                    ? 'This password reset link has expired or was already used. Request a new reset email from Sign In.'
                    : otpErr.message || 'This password reset link is invalid or expired. Request a new reset email from Sign In.'
                );
                setIsCheckingSession(false);
              }
              return;
            }
            if (otpData?.session?.user?.id && otpData?.session?.access_token) {
              if (!cancelled) {
                setHasRecoverySession(true);
                setIsCheckingSession(false);
              }
              return;
            }
          } catch (err: any) {
            stripRecoveryParams();
            if (!cancelled) {
              setHasRecoverySession(false);
              setError(
                err?.message || 'Unable to verify this password reset link. Request a new reset email from Sign In.'
              );
              setIsCheckingSession(false);
            }
            return;
          }
        }
      }

      // 2. Fallback: PKCE `?code=...`, implicit hash `#access_token=...&type=recovery`, or PASSWORD_RECOVERY event
      for (let attempt = 0; attempt < 8; attempt++) {
        try {
          const { data } = await sb.auth.getSession();
          if (data?.session?.user?.id && data?.session?.access_token) {
            if (!cancelled) {
              stripRecoveryParams();
              setHasRecoverySession(true);
              setIsCheckingSession(false);
            }
            return;
          }
        } catch {
          // retry briefly
        }
        await new Promise((resolve) => setTimeout(resolve, 250));
        if (cancelled) return;
      }

      if (!cancelled) {
        setHasRecoverySession(false);
        setError(
          'No active recovery session was found. The link may have expired or already been used—request a new reset email from Sign In.'
        );
        setIsCheckingSession(false);
      }
    };

    void verifySession();
    return () => {
      cancelled = true;
    };
  }, [isOpen, tokenHash, initialError]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setError(null);

    if (newPassword.trim().length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('New password and confirmation do not match.');
      return;
    }

    const sb = getSupabase();
    if (!sb?.auth) {
      setError('Authentication service is unavailable right now.');
      return;
    }

    setIsSubmitting(true);
    try {
      const { error: updateErr } = await sb.auth.updateUser({ password: newPassword });
      if (updateErr) throw updateErr;

      setSucceeded(true);
      setNewPassword('');
      setConfirmPassword('');
      triggerNotification?.('Password updated. You are signed in with a live cloud session.');
    } catch (err: any) {
      setError(err?.message || 'Unable to update your password. Request a new reset link and try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[1000010] bg-black/85 backdrop-blur-md flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="password-recovery-title"
    >
      <div className="w-full max-w-md bg-[#070709] border border-zinc-800/90 rounded-2xl shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 bg-[#0a0a0d] border-b border-zinc-800/80 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center shrink-0">
              <KeyRound className="w-4 h-4 text-emerald-400" />
            </div>
            <div className="min-w-0">
              <h2 id="password-recovery-title" className="text-sm font-semibold text-zinc-100 tracking-tight truncate">
                {succeeded ? 'Password Updated' : 'Reset Your Password'}
              </h2>
              <p className="text-xs text-zinc-400 truncate">
                {succeeded
                  ? 'Your cloud account session is active'
                  : 'Set a new password for your Nexus Core account'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close password reset"
            className="w-8 h-8 rounded-lg bg-[#111116] hover:bg-zinc-800 border border-zinc-800/90 text-zinc-400 hover:text-zinc-100 flex items-center justify-center transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4">
          {isCheckingSession ? (
            <div className="py-6 flex flex-col items-center justify-center gap-2.5 text-zinc-300">
              <Loader2 className="w-5 h-5 animate-spin text-emerald-400" />
              <p className="text-xs text-zinc-400">Verifying recovery link...</p>
            </div>
          ) : succeeded ? (
            <div className="space-y-4">
              <div className="p-3.5 rounded-xl bg-emerald-950/35 border border-emerald-500/35 flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                <p className="text-xs text-emerald-100 leading-relaxed">
                  Your password has been saved securely via Supabase Auth. Use this email and password anytime to sign in with full cloud sync.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  onSuccess?.();
                  onClose();
                }}
                className="w-full py-2.5 px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-xs font-semibold transition-colors cursor-pointer"
              >
                Continue to Nexus Core
              </button>
            </div>
          ) : !hasRecoverySession ? (
            <div className="space-y-4">
              <div className="p-3.5 rounded-xl bg-rose-950/35 border border-rose-500/35 flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                <p className="text-xs text-rose-200 leading-relaxed">
                  {error || 'This password reset link is invalid or expired. Request a new reset email from Sign In.'}
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="w-full py-2.5 px-4 rounded-xl bg-[#111116] hover:bg-zinc-800 border border-zinc-800 text-zinc-100 text-xs font-semibold transition-colors cursor-pointer"
              >
                Back to Sign In
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                  New Password
                </label>
                <div className="relative">
                  <input
                    type={showNewPassword ? 'text' : 'password'}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Minimum 6 characters"
                    autoComplete="new-password"
                    className="w-full bg-[#111116] border border-zinc-800/90 focus:border-emerald-400 rounded-xl pl-3.5 pr-10 py-2.5 text-sm text-zinc-100 placeholder-zinc-500 outline-none transition-colors"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPassword((v) => !v)}
                    aria-label={showNewPassword ? 'Hide new password' : 'Show new password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-zinc-500 hover:text-zinc-200 cursor-pointer"
                  >
                    {showNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                  Confirm New Password
                </label>
                <div className="relative">
                  <input
                    type={showConfirmPassword ? 'text' : 'password'}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter your new password"
                    autoComplete="new-password"
                    className="w-full bg-[#111116] border border-zinc-800/90 focus:border-emerald-400 rounded-xl pl-3.5 pr-10 py-2.5 text-sm text-zinc-100 placeholder-zinc-500 outline-none transition-colors"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword((v) => !v)}
                    aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-zinc-500 hover:text-zinc-200 cursor-pointer"
                  >
                    {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {error && (
                <div className="p-3 rounded-xl bg-rose-950/35 border border-rose-500/35 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                  <p className="text-xs text-rose-200 leading-relaxed">{error}</p>
                </div>
              )}

              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full py-2.5 px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-zinc-950 text-xs font-semibold transition-colors cursor-pointer flex items-center justify-center gap-2"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Saving Password...</span>
                  </>
                ) : (
                  <span>Save New Password</span>
                )}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};

export default PasswordRecoveryModal;

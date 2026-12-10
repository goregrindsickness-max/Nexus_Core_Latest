import React, { useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { CreditCard, X, RefreshCw, CheckSquare, ArrowUpRight } from 'lucide-react';
import { getSupabase } from '../../../../supabase';
import { authFetch } from '../../../../utils/apiConfig';

interface LabelOAuthModalProps {
  labelOAuthProcessor: { id: 'stripe' | 'paypal'; name: string } | null;
  setLabelOAuthProcessor:
    | React.Dispatch<React.SetStateAction<{ id: 'stripe' | 'paypal'; name: string } | null>>
    | ((proc: { id: 'stripe' | 'paypal'; name: string } | null) => void);
  labelOAuthStep: number;
  setLabelOAuthStep: (step: number) => void;
  userProfile: any;
  setUserProfile: (profile: any) => void;
  showLocalToast: (msg: string) => void;
}

export const LabelOAuthModal: React.FC<LabelOAuthModalProps> = ({
  labelOAuthProcessor,
  setLabelOAuthProcessor,
  labelOAuthStep,
  setLabelOAuthStep,
  userProfile,
  setUserProfile,
  showLocalToast,
}) => {
  const [expressLoading, setExpressLoading] = useState(false);

  const handleLaunchExpressOnboarding = async () => {
    setExpressLoading(true);
    try {
      const res = await authFetch('/api/stripe/connect/create-account', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          entityType: 'label',
          entityId: userProfile?.id,
          entityName: userProfile?.label_name || userProfile?.name || 'Record Label',
          email: userProfile?.email || undefined,
          businessType: 'company',
          returnUrl: `${window.location.origin}/?stripe_connect=return&entity_type=label&entity_id=${encodeURIComponent(
            userProfile?.id || ''
          )}`,
          refreshUrl: `${window.location.origin}/?stripe_connect=refresh&entity_type=label&entity_id=${encodeURIComponent(
            userProfile?.id || ''
          )}`,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'Failed to start Stripe Express onboarding.');
      }
      if (data?.accountId) {
        setUserProfile({
          ...userProfile,
          stripe_account_id: data.accountId,
          label_stripe_connected: true,
        });
      }
      const redirectUrl = data?.url || data?.onboardingUrl;
      if (redirectUrl) {
        window.location.href = redirectUrl;
      } else {
        setLabelOAuthStep(2);
      }
    } catch (err: any) {
      showLocalToast(`⚠️ Stripe Express error: ${err.message}`);
    } finally {
      setExpressLoading(false);
    }
  };

  return (
    <AnimatePresence>
      {labelOAuthProcessor && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm"
        >
          <motion.div
            initial={{ scale: 0.95, opacity: 0, y: 10 }}
            animate={{ scale: 1, opacity: 1, y: 0 }}
            exit={{ scale: 0.95, opacity: 0, y: 10 }}
            className="bg-[#121216] border border-zinc-800 rounded-2xl p-6 w-full max-w-sm relative shadow-2xl overflow-hidden text-white"
          >
            <div className="absolute top-4 right-4">
              <button
                type="button"
                onClick={() => setLabelOAuthProcessor(null)}
                className="p-2 bg-[#18181b] hover:bg-zinc-800 rounded-lg text-zinc-400 hover:text-white transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="text-center space-y-4 mt-2">
              <div className="w-14 h-14 bg-[#09090b] border border-zinc-800 rounded-xl mx-auto flex items-center justify-center text-2xl">
                <CreditCard className="w-7 h-7 text-[#00ffcc]" />
              </div>

              {labelOAuthStep === 0 && (
                <div className="space-y-4">
                  <h3 className="text-lg font-bold text-white font-display tracking-wide">
                    Connect {labelOAuthProcessor.name}
                  </h3>
                  <p className="text-xs text-zinc-400 leading-relaxed px-2">
                    Authorize your label payout account securely via{' '}
                    {labelOAuthProcessor.name}. No manual secret keys required.
                  </p>

                  {labelOAuthProcessor.id === 'stripe' ? (
                    <div className="space-y-2.5">
                      <button
                        type="button"
                        disabled={expressLoading}
                        onClick={handleLaunchExpressOnboarding}
                        className="w-full bg-[#00ffcc] hover:bg-[#00e6b8] text-black py-3 rounded-xl text-xs font-mono font-black uppercase tracking-wider transition cursor-pointer flex items-center justify-center gap-1.5 disabled:opacity-50"
                      >
                        {expressLoading ? (
                          <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <ArrowUpRight className="w-3.5 h-3.5" />
                        )}
                        {expressLoading ? 'Starting Stripe Express...' : 'Onboard via Stripe Express'}
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          setLabelOAuthStep(1);
                          try {
                            const entityId = encodeURIComponent(userProfile?.id || '');
                            const response = await authFetch(
                              `/api/auth/stripe/url?entityType=label&entityId=${entityId}`
                            );
                            const data = await response.json();
                            if (!response.ok || !data?.url) {
                              throw new Error(data?.error || 'Failed to fetch authorization URL');
                            }
                            const width = 600,
                              height = 700;
                            const left = window.screen.width / 2 - width / 2;
                            const top = window.screen.height / 2 - height / 2;
                            const authWindow = window.open(
                              data.url,
                              'stripe_oauth_popup',
                              `width=${width},height=${height},top=${top},left=${left}`
                            );
                            if (!authWindow) {
                              setLabelOAuthStep(0);
                              showLocalToast('⚠️ POPUP BLOCKED: Please enable popups.');
                            }
                          } catch (err: any) {
                            setLabelOAuthStep(0);
                            showLocalToast(`⚠️ Connection error: ${err.message}`);
                          }
                        }}
                        className="w-full bg-[#18181b] hover:bg-zinc-800 border border-zinc-700 text-zinc-200 py-2.5 rounded-xl text-[11px] font-mono font-bold uppercase tracking-wider transition cursor-pointer"
                      >
                        Link Existing Stripe Account (OAuth)
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={async () => {
                        setLabelOAuthStep(1);
                        try {
                          const entityId = encodeURIComponent(userProfile?.id || '');
                          const response = await authFetch(
                            `/api/auth/paypal/url?entityType=label&entityId=${entityId}`
                          );
                          const data = await response.json();
                          if (!response.ok || !data?.url) {
                            throw new Error(data?.error || 'Failed to fetch authorization URL');
                          }
                          const width = 600,
                            height = 700;
                          const left = window.screen.width / 2 - width / 2;
                          const top = window.screen.height / 2 - height / 2;
                          const authWindow = window.open(
                            data.url,
                            'paypal_oauth_popup',
                            `width=${width},height=${height},top=${top},left=${left}`
                          );
                          if (!authWindow) {
                            setLabelOAuthStep(0);
                            showLocalToast('⚠️ POPUP BLOCKED: Please enable popups.');
                          }
                        } catch (err: any) {
                          setLabelOAuthStep(0);
                          showLocalToast(`⚠️ Connection error: ${err.message}`);
                        }
                      }}
                      className="w-full mt-2 bg-[#00ffcc] hover:bg-[#00e6b8] text-black py-3 rounded-xl text-xs font-mono font-black uppercase tracking-wider transition cursor-pointer"
                    >
                      Authorize {labelOAuthProcessor.name}
                    </button>
                  )}
                </div>
              )}

              {labelOAuthStep === 1 && (
                <div className="space-y-4 min-h-[160px] flex flex-col justify-center items-center">
                  <RefreshCw className="w-8 h-8 text-[#A855F7] animate-spin" />
                  <p className="text-[10px] font-mono text-zinc-300 uppercase tracking-widest font-extrabold">
                    Waiting for Authorization...
                  </p>
                  <p className="text-[10px] text-zinc-500 max-w-[220px]">
                    Complete authorization in the popup window.
                  </p>
                  <div className="flex flex-col gap-2 w-full pt-2">
                    {labelOAuthProcessor.id === 'stripe' && (
                      <button
                        type="button"
                        disabled={expressLoading}
                        onClick={handleLaunchExpressOnboarding}
                        className="text-[10px] font-mono text-[#00ffcc] uppercase tracking-wider border border-[#00ffcc]/40 px-3 py-2 rounded-lg hover:bg-[#00ffcc]/10 transition cursor-pointer"
                      >
                        {expressLoading ? 'Starting Express...' : 'Switch to Stripe Express Onboarding'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setLabelOAuthStep(0)}
                      className="text-[10px] font-mono text-zinc-400 hover:text-white uppercase tracking-wider px-3 py-1.5 cursor-pointer"
                    >
                      Back
                    </button>
                  </div>
                </div>
              )}

              {labelOAuthStep === 2 && (
                <div className="space-y-4 min-h-[160px] flex flex-col justify-center items-center">
                  <div className="w-12 h-12 bg-emerald-500/20 rounded-full flex items-center justify-center mx-auto mb-2">
                    <CheckSquare className="w-6 h-6 text-emerald-400" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-white uppercase tracking-wider font-display">
                      Account Linked
                    </h3>
                    <p className="text-[11px] text-zinc-400 mt-1">
                      Label payout routing synchronized.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        const supabase = getSupabase();
                        if (supabase && userProfile?.id) {
                          await supabase
                            .from('profiles')
                            .update({
                              stripe_account_id: userProfile.stripe_account_id || null,
                              paypal_email: userProfile.paypal_email || null,
                              updated_at: new Date().toISOString(),
                            })
                            .eq('id', userProfile.id);
                        }
                      } catch (e) {
                        console.error('Database profile sync error:', e);
                      }

                      showLocalToast(`${labelOAuthProcessor.name} successfully linked!`);
                      setLabelOAuthProcessor(null);
                    }}
                    className="w-full mt-2 bg-[#00ffcc] text-black py-2.5 rounded-xl text-xs font-black uppercase tracking-wider hover:bg-[#00e6b8] transition cursor-pointer"
                  >
                    Complete setup
                  </button>
                </div>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

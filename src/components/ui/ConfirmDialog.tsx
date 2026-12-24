import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { AlertTriangle, X } from 'lucide-react';

export interface ConfirmDialogProps {
  isOpen: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'danger' | 'warning';
  isBusy?: boolean;
  onConfirm: () => void | Promise<void>;
  onCancel: () => void;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  isOpen,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  tone = 'danger',
  isBusy = false,
  onConfirm,
  onCancel,
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isBusy) {
        onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, isBusy, onCancel]);

  const isDanger = tone === 'danger';
  const dialogNode = (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          key="nexus-confirm-dialog-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onClick={() => {
            if (!isBusy) onCancel();
          }}
          className="fixed inset-0 z-[100050] flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
        >
          <motion.div
            key="nexus-confirm-dialog-panel"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="nexus-confirm-dialog-title"
            aria-describedby="nexus-confirm-dialog-desc"
            initial={{ opacity: 0, scale: 0.96, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 10 }}
            transition={{ duration: 0.16 }}
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-md rounded-2xl bg-[#090a0f] border shadow-[0_24px_80px_rgba(0,0,0,0.92)] overflow-hidden ${
              isDanger ? 'border-rose-500/35' : 'border-amber-500/35'
            }`}
          >
            <div className="p-5 sm:p-6 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  <div
                    className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${
                      isDanger
                        ? 'bg-rose-500/12 border-rose-500/35 text-rose-400'
                        : 'bg-amber-500/12 border-amber-500/35 text-amber-400'
                    }`}
                  >
                    <AlertTriangle className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <h3
                      id="nexus-confirm-dialog-title"
                      className="text-sm sm:text-base font-bold text-white leading-snug"
                    >
                      {title}
                    </h3>
                    <p
                      id="nexus-confirm-dialog-desc"
                      className="mt-1.5 text-xs sm:text-sm text-zinc-400 leading-relaxed whitespace-pre-line"
                    >
                      {description}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={onCancel}
                  aria-label="Close confirmation dialog"
                  className="w-8 h-8 rounded-lg flex items-center justify-center text-zinc-500 hover:text-white hover:bg-zinc-900 transition-colors cursor-pointer disabled:opacity-40 shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-zinc-800/80">
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={onCancel}
                  className="min-h-[40px] px-4 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-xs font-semibold text-zinc-200 transition-colors cursor-pointer disabled:opacity-40"
                >
                  {cancelLabel}
                </button>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => {
                    void onConfirm();
                  }}
                  className={`min-h-[40px] px-4 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 ${
                    isDanger
                      ? 'bg-rose-600 hover:bg-rose-500 text-white shadow-lg shadow-rose-950/50'
                      : 'bg-amber-500 hover:bg-amber-400 text-black shadow-lg shadow-amber-950/50'
                  }`}
                >
                  {isBusy ? 'Working...' : confirmLabel}
                </button>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );

  if (typeof document !== 'undefined' && document.body) {
    return createPortal(dialogNode, document.body);
  }
  return dialogNode;
};

export default ConfirmDialog;

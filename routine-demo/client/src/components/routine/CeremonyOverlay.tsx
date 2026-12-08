import React from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';

export interface CeremonyState {
  kind: 'sunrise' | 'nightfall';
  title: string;
  headline: string;
  comparison: string;
}

interface CeremonyOverlayProps {
  ceremony: CeremonyState | null;
  onDismiss: () => void;
}

export const CeremonyOverlay: React.FC<CeremonyOverlayProps> = ({
  ceremony,
  onDismiss,
}) => {
  const isDawn = ceremony?.kind === 'sunrise';
  return createPortal(
    <AnimatePresence>
      {ceremony && (
        <motion.div
          role="dialog"
          aria-modal="true"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
          onClick={onDismiss}
          className="fixed inset-0 z-50 flex items-center justify-center cursor-pointer select-none"
          style={{
            background: isDawn
              ? 'linear-gradient(180deg, #F5EFE6 0%, #E7DCCB 100%)'
              : 'linear-gradient(180deg, #0C0C0F 0%, #000000 100%)',
            color: isDawn ? '#1B1714' : '#ECECF0',
          }}
        >
          <div className="max-w-[340px] w-full px-8 flex flex-col items-center text-center">
            {/* Pure geometric horological mark (zero clipart icons) */}
            <motion.div
              initial={{ scale: 0.85, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
              className="mb-9 w-12 h-12 rounded-full flex items-center justify-center"
              style={{
                border: isDawn
                  ? '1px solid rgba(27,23,20,0.2)'
                  : '1px solid rgba(236,236,240,0.2)',
              }}
            >
              <span
                className="w-2.5 h-2.5 rounded-full"
                style={{
                  backgroundColor: isDawn ? '#D9531E' : '#ECECF0',
                }}
              />
            </motion.div>

            <div className="space-y-2.5">
              <div className="text-[34px] font-light tracking-[-0.02em] leading-none">
                {ceremony.title}
              </div>

              {ceremony.headline && (
                <div className="text-[13px] tabular-nums opacity-60">
                  {ceremony.headline}
                </div>
              )}

              <div className="pt-3">
                <span
                  className="inline-block px-4 py-1.5 rounded-full text-[12px] tabular-nums"
                  style={{
                    border: isDawn
                      ? '1px solid rgba(27,23,20,0.16)'
                      : '1px solid rgba(236,236,240,0.2)',
                  }}
                >
                  {ceremony.comparison}
                </span>
              </div>
            </div>

            <div className="mt-14 text-[11px] tracking-[0.12em] opacity-45">
              轻点任意处继续
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
};

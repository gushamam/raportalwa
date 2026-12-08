import React from 'react';
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';
import { extractReadableErrorMessage } from '../utils/api';

export interface ToastItem {
  id: string;
  type: 'success' | 'error' | 'info';
  message: string;
}

interface ToastContainerProps {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}

function formatToastMessage(message: unknown): string {
  return extractReadableErrorMessage(message, 'Terjadi kesalahan.');
}

export const ToastContainer: React.FC<ToastContainerProps> = ({ toasts, onDismiss }) => {
  if (toasts.length === 0) return null;

  return (
    <div className="no-print fixed bottom-5 right-5 z-50 flex max-w-md flex-col gap-2.5">
      {toasts.map((t) => {
        const styles =
          t.type === 'success'
            ? 'border-emerald-700/30 bg-[#064e3b] text-white'
            : t.type === 'error'
            ? 'border-red-300 bg-red-900 text-white'
            : 'border-[#d4af37]/50 bg-[#fdfaf3] text-slate-900';

        const Icon =
          t.type === 'success' ? CheckCircle2 : t.type === 'error' ? AlertCircle : Info;

        return (
          <div
            key={t.id}
            role="status"
            className={`flex items-start gap-3 rounded-xl border px-4 py-3 shadow-lg transition-all duration-200 ${styles}`}
          >
            <Icon className="mt-0.5 h-4 w-4 shrink-0" />
            <p className="min-w-0 flex-1 break-words text-sm font-medium leading-snug">
              {formatToastMessage(t.message)}
            </p>
            <button
              type="button"
              onClick={() => onDismiss(t.id)}
              className="rounded p-0.5 opacity-75 hover:opacity-100"
              aria-label="Tutup notifikasi"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
};

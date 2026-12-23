import { useEffect } from 'react';
import { CheckCircle2, AlertCircle, X } from 'lucide-react';

export default function Toast({ toast, onClose }) {
  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(() => {
      onClose();
    }, 3800);
    return () => clearTimeout(timer);
  }, [toast, onClose]);

  if (!toast) return null;
  const isError = toast.type === 'error';

  return (
    <div
      role="status"
      aria-live="polite"
      className={`no-print fixed bottom-5 right-5 z-50 flex max-w-sm items-start gap-3 rounded-lg border bg-white px-4 py-3 text-sm shadow-lg transition-all ${
        isError
          ? 'border-[#FECACA] text-[#991B1B]'
          : 'border-[#BBF7D0] text-[#14532D]'
      }`}
    >
      {isError ? (
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
      ) : (
        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
      )}
      <p className="flex-1 leading-snug text-[#18181B]">{toast.message}</p>
      <button
        type="button"
        onClick={onClose}
        aria-label="Dismiss notification"
        className="rounded p-0.5 text-[#71717A] hover:text-[#18181B]"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}

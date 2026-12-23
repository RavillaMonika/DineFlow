import { useEffect, useState } from 'react';
import { X, Download, Printer, ExternalLink } from 'lucide-react';
import { dineflowApi } from '../api/dineflowApi.js';

export default function TableQRModal({ tableNumber, onClose, onOpenCustomer }) {
  const [qrData, setQrData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!tableNumber) return undefined;
    let active = true;
    setLoading(true);
    setError('');
    dineflowApi
      .getTableQR(tableNumber)
      .then((data) => {
        if (active) setQrData(data);
      })
      .catch((err) => {
        if (active) setError(err.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [tableNumber]);

  if (!tableNumber) return null;

  function handleDownload() {
    if (!qrData?.dataUrl) return;
    const link = document.createElement('a');
    link.href = qrData.dataUrl;
    link.download = `DineFlow-Table-${String(tableNumber).padStart(2, '0')}-QR.png`;
    link.click();
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 print:static print:bg-white print:p-0"
      role="dialog"
      aria-modal="true"
      aria-labelledby="table-qr-title"
    >
      <div className="printable-receipt w-full max-w-sm rounded-xl border border-[#E5E5E0] bg-white p-6 shadow-xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 id="table-qr-title" className="font-display text-lg font-bold text-[#18181B]">
              Table {String(tableNumber).padStart(2, '0')} QR Code
            </h3>
            {qrData && (
              <p className="text-xs text-[#71717A]">
                {qrData.section} · {qrData.capacity} seats · Code {qrData.qrCode}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close QR modal"
            className="no-print rounded-lg p-1.5 text-[#71717A] hover:bg-[#F6F6F3] hover:text-[#18181B]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-5 flex flex-col items-center rounded-lg border border-[#E5E5E0] bg-[#FAF9F6] p-5">
          {loading ? (
            <div className="h-56 w-56 animate-pulse rounded-lg bg-[#E5E5E0]" />
          ) : error ? (
            <p className="py-12 text-center text-xs text-[#991B1B]">{error}</p>
          ) : (
            <>
              <img
                src={qrData.dataUrl}
                alt={`QR code for Table ${String(tableNumber).padStart(2, '0')}`}
                className="h-56 w-56 rounded-lg bg-white p-2 border border-[#E5E5E0]"
              />
              <p className="mt-3 text-center text-xs text-[#52525B]">
                Scan to browse the menu, place orders, track each dish live, and pay for Table{' '}
                {String(tableNumber).padStart(2, '0')}.
              </p>
              {qrData.qrPath && (
                <p className="mt-2 break-all text-center font-mono text-[10px] text-[#71717A]">
                  {qrData.qrPath}
                </p>
              )}
            </>
          )}
        </div>

        {qrData && (
          <div className="no-print mt-5 flex flex-col gap-2">
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={handleDownload}
                className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-[#D4D4CE] bg-white px-3 py-2 text-xs font-medium text-[#18181B] hover:bg-[#F6F6F3]"
              >
                <Download className="h-3.5 w-3.5" />
                Download PNG
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-[#D4D4CE] bg-white px-3 py-2 text-xs font-medium text-[#18181B] hover:bg-[#F6F6F3]"
              >
                <Printer className="h-3.5 w-3.5" />
                Print Card
              </button>
            </div>
            {onOpenCustomer && (
              <button
                type="button"
                onClick={() => {
                  let tok = '';
                  if (qrData.qrPath) {
                    try {
                      tok = new URL(qrData.qrPath, window.location.origin).searchParams.get('t') || '';
                    } catch {
                      tok = '';
                    }
                  }
                  onClose();
                  onOpenCustomer(tableNumber, tok);
                }}
                className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg bg-[#14532D] px-4 py-2 text-xs font-medium text-white hover:bg-[#166534]"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Open Customer View for T-{String(tableNumber).padStart(2, '0')}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

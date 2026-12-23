import { useEffect, useId, useRef, useState } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import { Camera, Upload, X, AlertCircle } from 'lucide-react';
import { parseQRData } from '../api/dineflowApi.js';

export default function QRScannerModal({ tables = [], onScanTable, onClose }) {
  const scannerElId = `qr-reader-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const scannerRef = useRef(null);
  const fileInputRef = useRef(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [error, setError] = useState('');
  const [statusMsg, setStatusMsg] = useState('');

  async function stopCamera() {
    if (scannerRef.current) {
      try {
        if (scannerRef.current.isScanning) {
          await scannerRef.current.stop();
        }
        scannerRef.current.clear();
      } catch {
        // Ignore teardown errors
      }
      scannerRef.current = null;
    }
    setCameraActive(false);
  }

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, []);

  function handleDecoded(decodedText) {
    const { tableNumber: tableNum, tableToken } = parseQRData(decodedText);
    if (!tableNum) {
      setError('This QR code is not a valid DineFlow table code.');
      return false;
    }
    const exists = tables.length === 0 || tables.some((t) => t.tableNumber === tableNum);
    if (!exists) {
      setError(`Table ${tableNum} does not exist in this restaurant.`);
      return false;
    }
    stopCamera();
    onScanTable(tableNum, tableToken);
    return true;
  }

  async function handleStartCamera() {
    setError('');
    setStatusMsg('Starting camera...');
    try {
      await stopCamera();
      const html5QrCode = new Html5Qrcode(scannerElId);
      scannerRef.current = html5QrCode;
      await html5QrCode.start(
        { facingMode: 'environment' },
        { fps: 10, qrbox: { width: 220, height: 220 } },
        (decodedText) => {
          handleDecoded(decodedText);
        },
        () => {
          // Ignore frame-by-frame decode misses
        }
      );
      setCameraActive(true);
      setStatusMsg('');
    } catch (err) {
      setStatusMsg('');
      setCameraActive(false);
      setError(
        err?.message?.includes('Permission')
          ? 'Camera permission denied. You can upload a table QR image or pick your table below.'
          : 'Camera unavailable in this browser. Upload a QR code image or select your table below.'
      );
    }
  }

  async function handleFileUpload(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setStatusMsg('Reading QR image...');
    try {
      await stopCamera();
      const tempScanner = new Html5Qrcode(scannerElId);
      const decodedText = await tempScanner.scanFile(file, true);
      tempScanner.clear();
      setStatusMsg('');
      handleDecoded(decodedText);
    } catch {
      setStatusMsg('');
      setError('Could not detect a valid QR code in that image. Try another photo or select your table below.');
    } finally {
      e.target.value = '';
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="qr-scan-title"
    >
      <div className="w-full max-w-md rounded-xl border border-[#E5E5E0] bg-white p-6 shadow-xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 id="qr-scan-title" className="font-display text-lg font-bold text-[#18181B]">
              Scan Table QR Code
            </h3>
            <p className="mt-0.5 text-xs text-[#71717A]">
              Use your device camera, upload a QR image, or select your table manually.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              stopCamera();
              onClose();
            }}
            aria-label="Close scanner"
            className="rounded-lg p-1.5 text-[#71717A] hover:bg-[#F6F6F3] hover:text-[#18181B]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 overflow-hidden rounded-lg border border-[#E5E5E0] bg-[#111827]">
          <div id={scannerElId} className="min-h-[180px] w-full" />
        </div>

        {statusMsg && (
          <p className="mt-2.5 text-center text-xs text-[#52525B]">{statusMsg}</p>
        )}

        {error && (
          <div className="mt-3 flex items-start gap-2 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#991B1B]">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div className="mt-4 grid grid-cols-2 gap-2.5">
          {!cameraActive ? (
            <button
              type="button"
              onClick={handleStartCamera}
              className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-lg bg-[#9A3412] px-4 py-2 text-xs font-medium text-white hover:bg-[#7C2D12]"
            >
              <Camera className="h-4 w-4" />
              Start Camera
            </button>
          ) : (
            <button
              type="button"
              onClick={stopCamera}
              className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-lg border border-[#D4D4CE] bg-white px-4 py-2 text-xs font-medium text-[#18181B] hover:bg-[#F6F6F3]"
            >
              Stop Camera
            </button>
          )}

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-lg border border-[#D4D4CE] bg-white px-4 py-2 text-xs font-medium text-[#18181B] hover:bg-[#F6F6F3]"
          >
            <Upload className="h-4 w-4" />
            Upload QR Image
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={handleFileUpload}
            className="hidden"
          />
        </div>

        {tables.length > 0 && (
          <div className="mt-5 border-t border-[#E5E5E0] pt-4">
            <p className="text-xs font-medium text-[#52525B]">Or select your table directly</p>
            <div className="mt-2.5 grid grid-cols-4 gap-2">
              {tables.map((t) => (
                <button
                  key={t._id || t.tableNumber}
                  type="button"
                  onClick={() => {
                    stopCamera();
                    onScanTable(t.tableNumber);
                  }}
                  className="min-h-[38px] rounded-lg border border-[#E5E5E0] bg-[#FAF9F6] px-2 py-1.5 font-mono text-xs font-semibold text-[#18181B] hover:border-[#9A3412] hover:bg-[#FFF7ED] hover:text-[#9A3412]"
                >
                  T-{String(t.tableNumber).padStart(2, '0')}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

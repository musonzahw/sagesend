import { useEffect, useState } from 'react';
import { Download, Eye, Lock, ShieldCheck, X } from 'lucide-react';
import { decryptFramedStream } from '../utils/crypto';
import { formatBytes } from '../utils/format';

export interface PreviewTarget {
  fileName: string;
  fileSize: number;
  mimeType: string;
  downloadUrl: string;
  encrypted?: boolean;
  kdfSalt?: string;
  hasPin?: boolean;
}

interface MediaPreviewModalProps {
  target: PreviewTarget | null;
  defaultPassphrase: string;
  onClose: () => void;
}

function getPreviewKind(mimeType: string, fileName: string): 'video' | 'audio' | 'image' | 'pdf' | 'other' {
  const m = (mimeType || '').toLowerCase();
  const n = fileName.toLowerCase();
  if (m.startsWith('video/') || /\.(mp4|webm|mov|m4v)$/.test(n)) return 'video';
  if (m.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|webm)$/.test(n) && m.startsWith('audio')) return 'audio';
  if (m.startsWith('image/') || /\.(png|jpe?g|gif|webp|svg|avif)$/.test(n)) return 'image';
  if (m === 'application/pdf' || n.endsWith('.pdf')) return 'pdf';
  return 'other';
}

export function MediaPreviewModal({ target, defaultPassphrase, onClose }: MediaPreviewModalProps) {
  const [passphrase, setPassphrase] = useState(defaultPassphrase);
  const [pinInput, setPinInput] = useState('');
  const [unlockedPin, setUnlockedPin] = useState('');
  const [decryptedUrl, setDecryptedUrl] = useState<string | null>(null);
  const [decrypting, setDecrypting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setPassphrase(defaultPassphrase);
    setPinInput('');
    setUnlockedPin('');
    setError(null);
    setDecrypting(false);
    setDecryptedUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
  }, [target, defaultPassphrase]);

  useEffect(() => {
    return () => {
      if (decryptedUrl) URL.revokeObjectURL(decryptedUrl);
    };
  }, [decryptedUrl]);

  if (!target) return null;

  const basePreviewUrl = `${target.downloadUrl}?preview=1${unlockedPin ? `&pin=${encodeURIComponent(unlockedPin)}` : ''}`;
  const kind = getPreviewKind(target.mimeType, target.fileName);

  const handleDecrypt = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!target.kdfSalt || !passphrase.trim()) {
      setError('Enter the shared pairing key or passphrase used to encrypt this file.');
      return;
    }
    setDecrypting(true);
    setError(null);
    try {
      const fetchUrl = `${target.downloadUrl}${unlockedPin ? `?pin=${encodeURIComponent(unlockedPin)}` : ''}`;
      const res = await fetch(fetchUrl);
      if (!res.ok) {
        throw new Error(res.status === 401 ? 'PIN required before decryption.' : 'Failed to fetch encrypted stream.');
      }
      const buf = await res.arrayBuffer();
      const plainBlob = await decryptFramedStream(buf, passphrase.trim(), target.kdfSalt, target.mimeType);
      const objectUrl = URL.createObjectURL(plainBlob);
      setDecryptedUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return objectUrl;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Decryption failed — check key.');
    } finally {
      setDecrypting(false);
    }
  };

  const activeMediaSrc = target.encrypted ? decryptedUrl : basePreviewUrl;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#000000]/65 backdrop-blur-xs">
      <div className="w-full max-w-3xl rounded-2xl border border-[#E2DDD2] dark:border-[#262624] bg-[#FAF8F3] dark:bg-[#0A0A0A] p-6 space-y-4 shadow-2xl max-h-[90vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs text-[#6B675E] dark:text-[#9A958B] mb-0.5">
              <Eye className="w-3.5 h-3.5" />
              <span>HTTP 206 Stream Preview</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono-tabular">{formatBytes(target.fileSize)}</span>
              {target.encrypted && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1 text-[#15803D] dark:text-[#4ADE80]">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    AES-256-GCM E2EE
                  </span>
                </>
              )}
            </div>
            <h2 className="font-display text-lg font-semibold text-[#111110] dark:text-[#F5F1E8] truncate">
              {target.fileName}
            </h2>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {activeMediaSrc && (
              <a
                href={target.encrypted ? activeMediaSrc : `${target.downloadUrl}${unlockedPin ? `?pin=${encodeURIComponent(unlockedPin)}` : ''}`}
                download={target.fileName}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl bg-[#0B0B0A] text-[#F7F4ED] dark:bg-[#F5F1E8] dark:text-[#000000]"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{target.encrypted ? 'Save Decrypted' : 'Download'}</span>
              </a>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close preview"
              className="p-2 rounded-xl border border-[#E2DDD2] dark:border-[#1F1F1E] text-[#6B675E] dark:text-[#9A958B] hover:text-[#111110] dark:hover:text-[#F5F1E8] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* PIN Gate if needed */}
        {target.hasPin && !unlockedPin && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (pinInput.trim()) setUnlockedPin(pinInput.trim());
            }}
            className="flex flex-col sm:flex-row gap-2 p-4 rounded-xl border border-[#E2DDD2] dark:border-[#1F1F1E] bg-[#F7F4ED] dark:bg-[#000000]"
          >
            <div className="flex items-center gap-2 text-xs text-[#6B675E] dark:text-[#9A958B] sm:mr-2">
              <Lock className="w-3.5 h-3.5" />
              <span>PIN required</span>
            </div>
            <input
              type="password"
              value={pinInput}
              onChange={(e) => setPinInput(e.target.value)}
              placeholder="Enter transfer PIN"
              className="flex-1 px-3 py-1.5 text-xs rounded-lg border border-[#D5CFC2] dark:border-[#262624] bg-[#FAF8F3] dark:bg-[#0A0A0A] text-[#111110] dark:text-[#F5F1E8]"
            />
            <button
              type="submit"
              className="px-4 py-1.5 text-xs font-semibold rounded-lg bg-[#0B0B0A] text-[#F7F4ED] dark:bg-[#F5F1E8] dark:text-[#000000] cursor-pointer"
            >
              Unlock Stream
            </button>
          </form>
        )}

        {/* E2EE Decryption Gate */}
        {target.encrypted && !decryptedUrl && (!target.hasPin || unlockedPin) && (
          <form
            onSubmit={handleDecrypt}
            className="p-4 rounded-xl border border-[#E2DDD2] dark:border-[#1F1F1E] bg-[#F7F4ED] dark:bg-[#000000] space-y-3"
          >
            <div className="text-xs font-semibold text-[#111110] dark:text-[#F5F1E8]">
              Zero-Knowledge Decryption Key
            </div>
            <p className="text-xs text-[#6B675E] dark:text-[#9A958B]">
              This payload is encrypted with AES-256-GCM. Enter the sender’s shared passphrase or 6-digit pairing key to decrypt locally in your browser.
            </p>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={passphrase}
                onChange={(e) => setPassphrase(e.target.value)}
                placeholder="Shared key or passphrase"
                className="flex-1 px-3 py-2 text-xs font-mono-tabular rounded-xl border border-[#D5CFC2] dark:border-[#262624] bg-[#FAF8F3] dark:bg-[#0A0A0A] text-[#111110] dark:text-[#F5F1E8]"
              />
              <button
                type="submit"
                disabled={decrypting}
                className="px-4 py-2 text-xs font-semibold rounded-xl bg-[#0B0B0A] text-[#F7F4ED] dark:bg-[#F5F1E8] dark:text-[#000000] cursor-pointer disabled:opacity-50"
              >
                {decrypting ? 'Decrypting...' : 'Decrypt & Preview'}
              </button>
            </div>
            {error && <p className="text-xs text-[#B91C1C] dark:text-[#F87171]">{error}</p>}
          </form>
        )}

        {/* Media Viewport */}
        {activeMediaSrc && (!target.hasPin || unlockedPin) && (
          <div className="rounded-xl border border-[#E2DDD2] dark:border-[#1F1F1E] bg-[#F7F4ED] dark:bg-[#000000] overflow-hidden flex items-center justify-center min-h-[260px]">
            {kind === 'video' && (
              <video
                src={activeMediaSrc}
                controls
                autoPlay
                className="w-full max-h-[60vh] bg-black"
              />
            )}
            {kind === 'audio' && (
              <div className="w-full p-8 flex flex-col items-center gap-3">
                <span className="text-xs font-medium text-[#6B675E] dark:text-[#9A958B]">
                  Streaming audio track
                </span>
                <audio src={activeMediaSrc} controls className="w-full max-w-md" />
              </div>
            )}
            {kind === 'image' && (
              <img
                src={activeMediaSrc}
                alt={target.fileName}
                referrerPolicy="no-referrer"
                className="max-w-full max-h-[60vh] object-contain"
              />
            )}
            {kind === 'pdf' && (
              <iframe
                src={activeMediaSrc}
                title={target.fileName}
                className="w-full h-[60vh] border-0"
              />
            )}
            {kind === 'other' && (
              <div className="p-8 text-center space-y-2">
                <p className="text-sm font-medium text-[#111110] dark:text-[#F5F1E8]">
                  {target.encrypted
                    ? 'Payload decrypted locally and ready to save.'
                    : 'Binary file ready for direct download.'}
                </p>
                <p className="text-xs text-[#6B675E] dark:text-[#9A958B]">
                  Use the button above to save {target.fileName} to your device.
                </p>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

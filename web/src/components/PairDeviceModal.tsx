import { FormEvent, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Check, Copy, QrCode, Unlink, Wifi, X } from 'lucide-react';
import { NetworkInfo, PairingMode, PeerDevice } from '../types/transfer';
import { QrCodeSvg } from './QrCodeSvg';
import { buildPairingQrUrl, getPairingCoordinatorUrls } from '../utils/pairingQr';

interface PairDeviceModalProps {
  open: boolean;
  isDark: boolean;
  localPairCode: string;
  localDeviceName: string;
  networkInfo: NetworkInfo | null;
  coordinatorConnected: boolean;
  onlinePeers: PeerDevice[];
  pairedPeers: PeerDevice[];
  pairFeedback: { tone: 'neutral' | 'success' | 'error'; text: string } | null;
  onClose: () => void;
  onRegenerateCode: () => void;
  onSubmitPairCode: (code: string, mode: PairingMode) => void;
  onUnpairPeer: (peerId: string) => void;
  onSelectTarget: (peerId: string) => void;
}

export function PairDeviceModal({
  open,
  isDark,
  localPairCode,
  localDeviceName,
  networkInfo,
  coordinatorConnected,
  onlinePeers,
  pairedPeers,
  pairFeedback,
  onClose,
  onRegenerateCode,
  onSubmitPairCode,
  onUnpairPeer,
  onSelectTarget,
}: PairDeviceModalProps) {
  const [partnerCode, setPartnerCode] = useState('');
  const [copied, setCopied] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setPartnerCode('');
      setCopied(false);
      setNotice(null);
    }
  }, [open]);

  if (!open) return null;

  const pairingServerUrls = getPairingCoordinatorUrls(
    networkInfo?.lanUrls,
    networkInfo?.port || 3000,
    undefined,
    window.location.origin,
  );
  const pairingQrUrl = buildPairingQrUrl(pairingServerUrls, localPairCode);
  const digits = partnerCode.replace(/\D/g, '').slice(0, 6);

  const handleOpenNetworkSettings = async () => {
    const desktop = window.sagesendDesktop;
    if (!desktop) {
      setNotice('Open your computer’s Wi-Fi settings and join the phone hotspot.');
      return;
    }
    try {
      const opened = await desktop.openNetworkSettings();
      setNotice(
        opened
          ? 'Choose the phone hotspot in Wi-Fi settings, then return to SageSend.'
          : 'Open your computer’s Wi-Fi settings and join the phone hotspot.',
      );
    } catch (error) {
      setNotice(
        error instanceof Error
          ? error.message
          : 'Could not open Wi-Fi settings. Open them from your system tray.',
      );
    }
  };

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(localPairCode);
      setCopied(true);
      setNotice('Pairing code copied.');
      window.setTimeout(() => setCopied(false), 1800);
    } catch (error) {
      setNotice(
        error instanceof Error ? error.message : 'Could not copy the pairing code.',
      );
    }
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (digits.length !== 6) return;
    onSubmitPairCode(digits, 'hotspot-lan');
    setPartnerCode('');
  };

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#000000]/55 p-4 backdrop-blur-xs">
        <motion.div
          initial={{ opacity: 0, y: 12, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 8, scale: 0.98 }}
          transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
          className="max-h-[92vh] w-full max-w-2xl space-y-5 overflow-y-auto rounded-2xl border border-[#E2DDD2] bg-[#FAF8F3] p-5 shadow-xl dark:border-[#262624] dark:bg-[#0A0A0A] sm:p-6"
        >
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="font-display text-xl font-semibold text-[#111110] dark:text-[#F5F1E8]">
                Connect devices
              </h2>
              <p className="mt-1 text-xs text-[#6B675E] dark:text-[#9A958B]">
                Join the same phone hotspot. SageSend will find the other device automatically.
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close connect devices dialog"
              className="shrink-0 rounded-lg border border-[#E2DDD2] p-1.5 text-[#6B675E] hover:text-[#111110] dark:border-[#1F1F1E] dark:text-[#9A958B] dark:hover:text-[#F5F1E8]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <section className="space-y-3 rounded-2xl border border-[#E2DDD2] bg-[#F7F4ED] p-4 dark:border-[#1F1F1E] dark:bg-[#000000]">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex min-w-0 items-start gap-3">
                <Wifi className="mt-0.5 h-4 w-4 shrink-0 text-[#15803D] dark:text-[#4ADE80]" />
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-[#111110] dark:text-[#F5F1E8]">
                    {coordinatorConnected
                      ? 'SageSend desktop is ready'
                      : 'Waiting for SageSend desktop service'}
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-[#6B675E] dark:text-[#9A958B]">
                    On the phone, turn on Personal Hotspot and open SageSend. On this computer, join that hotspot. The phone will connect to this desktop and appear below.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void handleOpenNetworkSettings()}
                className="shrink-0 rounded-xl bg-[#4169E1] px-3.5 py-2 text-xs font-semibold text-[#F7F4ED] dark:bg-[#4169E1] dark:text-white"
              >
                Open Wi-Fi settings
              </button>
            </div>
            {(notice || pairFeedback) && (
              <p
                role="status"
                className={`text-xs ${
                  pairFeedback?.tone === 'error'
                    ? 'text-[#B91C1C] dark:text-[#F87171]'
                    : pairFeedback?.tone === 'success'
                      ? 'text-[#15803D] dark:text-[#4ADE80]'
                      : 'text-[#6B675E] dark:text-[#9A958B]'
                }`}
              >
                {pairFeedback?.text || notice}
              </p>
            )}
          </section>

          <section className="space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-sm font-semibold text-[#111110] dark:text-[#F5F1E8]">
                Devices online ({onlinePeers.length})
              </h3>
              {networkInfo?.lanIps?.length ? (
                <span className="truncate font-mono-tabular text-[11px] text-[#6B675E] dark:text-[#9A958B]">
                  Desktop IPs · {networkInfo.lanIps.join(' · ')}
                </span>
              ) : null}
            </div>
            {onlinePeers.length === 0 ? (
              <p className="rounded-xl border border-dashed border-[#D5CFC2] px-3.5 py-3 text-xs leading-relaxed text-[#6B675E] dark:border-[#262624] dark:text-[#9A958B]">
                {coordinatorConnected
                  ? 'No phone is connected yet. Turn on the phone hotspot, connect this PC to it, and keep SageSend open on the phone. If it still does not appear, allow SageSend through the desktop firewall and disable Wi-Fi client/AP isolation.'
                  : 'The desktop service is reconnecting. Keep SageSend open and check that the phone and computer are on the same hotspot.'}
              </p>
            ) : (
              <div className="space-y-2">
                {onlinePeers.map((peer) => (
                  <div
                    key={peer.id}
                    className="flex flex-col gap-3 rounded-xl border border-[#E2DDD2] bg-[#FAF8F3] p-3 dark:border-[#1F1F1E] dark:bg-[#0A0A0A] sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold text-[#111110] dark:text-[#F5F1E8]">
                        {peer.name}
                      </div>
                      <div className="truncate text-xs text-[#6B675E] dark:text-[#9A958B]">
                        {peer.platform} · {peer.ip}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onSubmitPairCode(peer.pairCode, 'hotspot-lan')}
                      className="shrink-0 rounded-xl bg-[#4169E1] px-3.5 py-2 text-xs font-semibold text-[#F7F4ED] dark:bg-[#4169E1] dark:text-white"
                    >
                      Connect
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="space-y-2.5 border-t border-[#E2DDD2] pt-4 dark:border-[#1F1F1E]">
            <h3 className="text-sm font-semibold text-[#111110] dark:text-[#F5F1E8]">
              Paired devices ({pairedPeers.length})
            </h3>
            {pairedPeers.length === 0 ? (
              <p className="text-xs text-[#6B675E] dark:text-[#9A958B]">
                Tap a device in Radar to request pairing. The other device must approve the request.
              </p>
            ) : (
              <div className="space-y-2">
                {pairedPeers.map((peer) => (
                  <div
                    key={peer.id}
                    className="flex flex-col gap-3 rounded-xl border border-[#E2DDD2] bg-[#F7F4ED] p-3 dark:border-[#1F1F1E] dark:bg-[#000000] sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold text-[#111110] dark:text-[#F5F1E8]">
                        {peer.name}
                      </div>
                      <div className="text-xs text-[#6B675E] dark:text-[#9A958B]">
                        {peer.platform} · Paired
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onSelectTarget(peer.id)}
                        className="rounded-xl bg-[#4169E1] px-3.5 py-2 text-xs font-semibold text-[#F7F4ED] dark:bg-[#4169E1] dark:text-white"
                      >
                        Open Transfer
                      </button>
                      <button
                        type="button"
                        onClick={() => onUnpairPeer(peer.id)}
                        aria-label={`Unpair ${peer.name}`}
                        className="rounded-lg border border-[#D5CFC2] p-2 text-[#6B675E] dark:border-[#262624] dark:text-[#9A958B]"
                      >
                        <Unlink className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <details className="rounded-xl border border-[#E2DDD2] p-3 dark:border-[#1F1F1E]">
            <summary className="cursor-pointer text-xs font-semibold text-[#111110] dark:text-[#F5F1E8]">
              Manual pairing fallback (QR or code)
            </summary>
            <div className="mt-4 grid gap-4 sm:grid-cols-[136px_1fr]">
              <div className="flex flex-col items-center gap-2">
                <QrCodeSvg value={pairingQrUrl} isDark={isDark} size={128} />
                <span className="text-center text-[11px] text-[#6B675E] dark:text-[#9A958B]">
                  Scan from Pair Devices on mobile
                </span>
              </div>
              <div className="min-w-0 space-y-3">
                <p className="text-[11px] font-medium text-[#111110] dark:text-[#F5F1E8]">
                  Pair code for {localDeviceName}
                </p>
                <p className="text-xs leading-relaxed text-[#6B675E] dark:text-[#9A958B]">
                  This QR includes the desktop service address. Use it only if automatic discovery does not connect the phone.
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono-tabular text-lg font-semibold tracking-widest text-[#111110] dark:text-[#F5F1E8]">
                    {localPairCode.slice(0, 3)} {localPairCode.slice(3)}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopyCode()}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[#D5CFC2] px-2.5 py-1.5 text-xs text-[#111110] dark:border-[#262624] dark:text-[#F5F1E8]"
                  >
                    {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    {copied ? 'Copied' : 'Copy code'}
                  </button>
                  <button
                    type="button"
                    onClick={onRegenerateCode}
                    className="shrink-0 rounded-lg border border-[#D5CFC2] px-2.5 py-1.5 text-xs text-[#111110] dark:border-[#262624] dark:text-[#F5F1E8]"
                  >
                    New key
                  </button>
                </div>
                <form onSubmit={handleSubmit} className="flex flex-col gap-2 sm:flex-row">
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={partnerCode}
                    onChange={(event) => setPartnerCode(event.target.value)}
                    placeholder="Other device’s 6-digit code"
                    className="min-w-0 flex-1 rounded-xl border border-[#E2DDD2] bg-[#FAF8F3] px-3 py-2 text-xs font-mono-tabular tracking-widest text-[#111110] dark:border-[#1F1F1E] dark:bg-[#0A0A0A] dark:text-[#F5F1E8]"
                  />
                  <button
                    type="submit"
                    disabled={digits.length !== 6}
                    className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#4169E1] px-3.5 py-2 text-xs font-semibold text-[#F7F4ED] disabled:opacity-40 dark:bg-[#4169E1] dark:text-white"
                  >
                    <QrCode className="h-3.5 w-3.5" />
                    Request pairing
                  </button>
                </form>
                {notice && !pairFeedback && (
                  <p role="status" className="text-xs text-[#6B675E] dark:text-[#9A958B]">
                    {notice}
                  </p>
                )}
              </div>
            </div>
          </details>

          <div className="flex items-center justify-end border-t border-[#E2DDD2] pt-3 dark:border-[#1F1F1E]">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-[#D5CFC2] px-4 py-2 text-xs font-medium text-[#111110] dark:border-[#262624] dark:text-[#F5F1E8]"
            >
              Done
            </button>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}

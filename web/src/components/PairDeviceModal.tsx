import { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Bluetooth,
  Check,
  Copy,
  ExternalLink,
  Link2,
  QrCode,
  Radio,
  RefreshCw,
  Unlink,
  Wifi,
  X,
} from 'lucide-react';
import { CustomHotspotConfig, NetworkInfo, PairingMode, PeerDevice } from '../types/transfer';
import { QrCodeSvg } from './QrCodeSvg';
import { buildWifiQrPayload } from './CustomHotspotModal';

interface PairDeviceModalProps {
  open: boolean;
  isDark: boolean;
  localPairCode: string;
  localDeviceName: string;
  customHotspot: CustomHotspotConfig;
  networkInfo: NetworkInfo | null;
  coordinatorConnected: boolean;
  onlinePeers: PeerDevice[];
  pairedPeers: PeerDevice[];
  pairFeedback: { tone: 'neutral' | 'success' | 'error'; text: string } | null;
  onClose: () => void;
  onOpenCustomHotspot: () => void;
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
  customHotspot,
  networkInfo,
  coordinatorConnected,
  onlinePeers,
  pairedPeers,
  pairFeedback,
  onClose,
  onOpenCustomHotspot,
  onRegenerateCode,
  onSubmitPairCode,
  onUnpairPeer,
  onSelectTarget,
}: PairDeviceModalProps) {
  const [pairingMode, setPairingMode] = useState<PairingMode>('qr-code');
  const [partnerCode, setPartnerCode] = useState('');
  const [hotspotHost, setHotspotHost] = useState<string>(customHotspot.hostIp || '192.168.43.1:2001');
  const [hotspotSsid, setHotspotSsid] = useState(customHotspot.ssid || 'SageSend-Direct');
  const [hotspotPassword, setHotspotPassword] = useState(customHotspot.password || '');
  const [bleDevices, setBleDevices] = useState<Array<{ id: string; name: string }>>([]);
  const [bleStatus, setBleStatus] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);

  useEffect(() => {
    if (open) {
      setHotspotSsid(customHotspot.ssid || 'SageSend-Direct');
      setHotspotPassword(customHotspot.password || '');
      const firstLanUrl = networkInfo?.lanUrls?.[0];
      const lanHost = firstLanUrl
        ? `${new URL(firstLanUrl).hostname}:${networkInfo?.port || 3000}`
        : null;
      const savedHost = customHotspot.hostIp;
      const isOldPhoneGateway = [
        '192.168.43.1:2001',
        '172.20.10.1:2006',
        '192.168.137.1:2024',
      ].includes(savedHost);
      setHotspotHost(
        (!isOldPhoneGateway && savedHost) ||
          lanHost ||
          `${window.location.hostname}:${networkInfo?.port || 3000}`
      );
    }
  }, [open, customHotspot, networkInfo]);

  if (!open) return null;

  const formattedCode = `${localPairCode.slice(0, 3)} ${localPairCode.slice(3)}`;
  const currentHost = window.location.hostname.toLowerCase();
  const isLoopbackHost =
    currentHost === 'localhost' ||
    currentHost === '127.0.0.1' ||
    currentHost === '::1';
  const cleanHotspotHost = hotspotHost.trim().replace(/^https?:\/\//, '').replace(/\/+$/, '');
  const isLegacyGateway = [
    '192.168.43.1:2001',
    '172.20.10.1:2006',
    '192.168.137.1:2024',
  ].includes(cleanHotspotHost);
  const isLoopbackCoordinator = [
    'localhost:3000',
    '127.0.0.1:3000',
    '::1:3000',
  ].includes(cleanHotspotHost);
  const configuredPairOrigin =
    cleanHotspotHost && !isLegacyGateway && !isLoopbackCoordinator
      ? `http://${cleanHotspotHost}`
      : null;
  const pairOrigin = isLoopbackHost
    ? configuredPairOrigin || networkInfo?.lanUrls?.[0] || null
    : window.location.origin;
  const activeQrUrl = `sagesend://pair?${new URLSearchParams({
    ...(pairOrigin ? { server: pairOrigin } : {}),
    code: localPairCode,
  }).toString()}`;
  const wifiJoinPayload = buildWifiQrPayload({
    ssid: hotspotSsid.trim() || 'SageSend-Direct',
    password: hotspotPassword.trim(),
    security: hotspotPassword.trim() ? customHotspot.security : 'nopass',
    hidden: customHotspot.hidden,
    band: customHotspot.band,
    hostIp: cleanHotspotHost || '192.168.43.1:2001',
  });

  const handleCopy = async (value: string, kind: 'link' | 'code') => {
    try {
      await navigator.clipboard.writeText(value);
      if (kind === 'link') {
        setCopiedLink(true);
        setTimeout(() => setCopiedLink(false), 1800);
      } else {
        setCopiedCode(true);
        setTimeout(() => setCopiedCode(false), 1800);
      }
    } catch {
      // Ignore
    }
  };

  const handleBleScan = async () => {
    const nav = navigator as Navigator & {
      bluetooth?: {
        requestDevice: (opts: { acceptAllDevices: boolean }) => Promise<{ id: string; name?: string }>;
      };
    };

    if (!nav.bluetooth) {
      setBleStatus(
        'Web Bluetooth is unavailable in this browser or iframe. Enter the nearby device’s 6-digit BLE passkey below or use the native Flutter desktop/mobile app for GATT scanning.'
      );
      return;
    }

    try {
      setBleStatus('Scanning nearby Bluetooth devices...');
      const device = await nav.bluetooth.requestDevice({ acceptAllDevices: true });
      setBleDevices((prev) => {
        if (prev.some((d) => d.id === device.id)) return prev;
        return [{ id: device.id, name: device.name || 'Unnamed BLE Peripheral' }, ...prev];
      });
      setBleStatus(`Discovered ${device.name || 'BLE device'}. Enter its 6-digit SageSend passkey to pair.`);
    } catch (err) {
      setBleStatus(
        err instanceof Error
          ? err.message
          : 'Bluetooth scan cancelled or restricted by browser permissions.'
      );
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const digits = partnerCode.replace(/\D/g, '').slice(0, 6);
    if (digits.length !== 6) return;
    onSubmitPairCode(digits, pairingMode);
    setPartnerCode('');
  };

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#000000]/55 backdrop-blur-xs">
        <motion.div
          initial={{ opacity: 0, y: 12, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 8, scale: 0.98 }}
          transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
          className="w-full max-w-xl rounded-2xl border border-[#E2DDD2] dark:border-[#262624] bg-[#FAF8F3] dark:bg-[#0A0A0A] p-6 space-y-5 shadow-xl max-h-[90vh] overflow-y-auto"
        >
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="font-display text-xl font-semibold text-[#111110] dark:text-[#F5F1E8]">
                Pair Sender &amp; Receiver
              </h2>
              <p className="text-xs text-[#6B675E] dark:text-[#9A958B] mt-0.5">
                Choose QR &amp; Code, Bluetooth proximity, or Private Hotspot LAN pairing.
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close pairing dialog"
              className="p-1.5 rounded-lg border border-[#E2DDD2] dark:border-[#1F1F1E] text-[#6B675E] dark:text-[#9A958B] hover:text-[#111110] dark:hover:text-[#F5F1E8] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {networkInfo?.lanUrls?.length ? (
            <div className="p-3.5 rounded-xl border border-[#E2DDD2] dark:border-[#1F1F1E] bg-[#F7F4ED] dark:bg-[#000000] space-y-2">
              <div className="text-xs font-semibold text-[#111110] dark:text-[#F5F1E8]">
                Connect Flutter mobile to this desktop
              </div>
              <p className="text-[11px] leading-relaxed text-[#6B675E] dark:text-[#9A958B]">
                On the phone, open Pair Devices → Coordinator Server URL and use an address
                on the same Wi-Fi or phone hotspot. The service listens on port {networkInfo.port}.
              </p>
              <div className="flex flex-wrap gap-2">
                {networkInfo.lanUrls.map((url) => (
                  <button
                    key={url}
                    type="button"
                    onClick={() => void handleCopy(url, 'link')}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#D5CFC2] dark:border-[#262624] text-[11px] font-mono-tabular text-[#111110] dark:text-[#F5F1E8] hover:bg-[#EFEAE0] dark:hover:bg-[#141414] cursor-pointer"
                    title="Copy this address for the Flutter mobile coordinator"
                  >
                    <Copy className="w-3 h-3" />
                    {url}
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          <div className="flex items-start gap-2 rounded-xl border border-[#E2DDD2] dark:border-[#262624] bg-[#F7F4ED] dark:bg-[#000000] p-3">
            <Wifi className="mt-0.5 h-4 w-4 shrink-0 text-[#15803D] dark:text-[#4ADE80]" />
            <p className="text-xs leading-relaxed text-[#6B675E] dark:text-[#9A958B]">
              {coordinatorConnected
                ? 'Connected to this SageSend network. Devices listed below are online now; request pairing and approve it on the other device.'
                : 'Not connected to the SageSend network. Connect the phone to a nearby desktop below first; both devices must use the same server.'}
            </p>
          </div>

          {/* Pairing Mode Switcher */}
          <div
            role="group"
            aria-label="Pairing mode"
            className="grid grid-cols-3 gap-1.5 p-1 rounded-xl border border-[#E2DDD2] dark:border-[#1F1F1E] bg-[#EFEAE0] dark:bg-[#000000]"
          >
            {(
              [
                { id: 'qr-code', label: 'QR & Code', Icon: QrCode },
                { id: 'bluetooth', label: 'Bluetooth', Icon: Bluetooth },
                { id: 'hotspot-lan', label: 'Hotspot LAN', Icon: Wifi },
              ] as const
            ).map(({ id, label, Icon }) => {
              const active = pairingMode === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setPairingMode(id)}
                  className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                    active
                      ? 'bg-[#0B0B0A] text-[#F7F4ED] dark:bg-[#F5F1E8] dark:text-[#000000]'
                      : 'text-[#6B675E] dark:text-[#9A958B] hover:text-[#111110] dark:hover:text-[#F5F1E8]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>

          {/* Mode-Specific Pairing Surface */}
          {pairingMode === 'bluetooth' ? (
            <div className="p-4 rounded-2xl border border-[#E2DDD2] dark:border-[#1F1F1E] bg-[#F7F4ED] dark:bg-[#000000] space-y-3.5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-semibold text-[#111110] dark:text-[#F5F1E8]">
                    Bluetooth Proximity Passkey ({localDeviceName})
                  </div>
                  <div className="font-mono-tabular text-2xl font-semibold tracking-widest text-[#111110] dark:text-[#F5F1E8] mt-0.5">
                    {formattedCode}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={onRegenerateCode}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-xl border border-[#D5CFC2] dark:border-[#262624] text-[#111110] dark:text-[#F5F1E8] hover:bg-[#EFEAE0] dark:hover:bg-[#141414] cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>New Key</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleBleScan}
                    className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold rounded-xl bg-[#0B0B0A] text-[#F7F4ED] dark:bg-[#F5F1E8] dark:text-[#000000] hover:opacity-90 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Radio className="w-3.5 h-3.5" />
                    <span>Scan Bluetooth</span>
                  </button>
                </div>
              </div>

              {bleStatus && (
                <p className="text-xs text-[#6B675E] dark:text-[#9A958B] leading-relaxed">
                  {bleStatus}
                </p>
              )}

              {bleDevices.length > 0 && (
                <div className="space-y-1.5 pt-1">
                  {bleDevices.map((d) => (
                    <div
                      key={d.id}
                      className="flex items-center justify-between px-3 py-2 rounded-xl border border-[#E2DDD2] dark:border-[#1F1F1E] bg-[#FAF8F3] dark:bg-[#0A0A0A] text-xs"
                    >
                      <span className="font-medium text-[#111110] dark:text-[#F5F1E8]">{d.name}</span>
                      <span className="font-mono-tabular text-[#6B675E] dark:text-[#9A958B]">
                        BLE Ready
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="p-4 rounded-2xl border border-[#E2DDD2] dark:border-[#1F1F1E] bg-[#F7F4ED] dark:bg-[#000000] space-y-4">
              {pairingMode === 'hotspot-lan' && (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[11px] font-medium text-[#6B675E] dark:text-[#9A958B] mb-1">
                        Hotspot Wi-Fi SSID
                      </label>
                      <input
                        type="text"
                        value={hotspotSsid}
                        onChange={(e) => setHotspotSsid(e.target.value)}
                        placeholder="SageSend-Direct"
                        className="w-full px-3 py-2 text-xs rounded-xl border border-[#E2DDD2] dark:border-[#1F1F1E] bg-[#FAF8F3] dark:bg-[#0A0A0A] text-[#111110] dark:text-[#F5F1E8]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-[#6B675E] dark:text-[#9A958B] mb-1">
                        Hotspot Password (optional)
                      </label>
                      <input
                        type="text"
                        value={hotspotPassword}
                        onChange={(e) => setHotspotPassword(e.target.value)}
                        placeholder="Open hotspot if blank"
                        className="w-full px-3 py-2 text-xs font-mono-tabular rounded-xl border border-[#E2DDD2] dark:border-[#1F1F1E] bg-[#FAF8F3] dark:bg-[#0A0A0A] text-[#111110] dark:text-[#F5F1E8]"
                      />
                    </div>
                  </div>
                  <label className="block text-xs font-medium text-[#111110] dark:text-[#F5F1E8]">
                    SageSend server host &amp; port
                  </label>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      value={hotspotHost}
                      onChange={(e) => setHotspotHost(e.target.value)}
                      placeholder="192.168.1.20:3000"
                      className="flex-1 px-3 py-2 text-xs font-mono-tabular rounded-xl border border-[#E2DDD2] dark:border-[#1F1F1E] bg-[#FAF8F3] dark:bg-[#0A0A0A] text-[#111110] dark:text-[#F5F1E8] focus:outline-none focus:border-[#0B0B0A] dark:focus:border-[#F5F1E8]"
                    />
                    {networkInfo?.lanIps?.[0] && (
                      <button
                        type="button"
                        onClick={() =>
                          setHotspotHost(`${networkInfo.lanIps[0]}:${networkInfo.port || 3000}`)
                        }
                        className="px-3 py-2 text-xs font-medium rounded-xl border border-[#D5CFC2] dark:border-[#262624] text-[#111110] dark:text-[#F5F1E8] hover:bg-[#EFEAE0] dark:hover:bg-[#141414] whitespace-nowrap cursor-pointer"
                      >
                        Use Detected Service IP
                      </button>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-[11px] text-[#6B675E] dark:text-[#9A958B]">
                      Join the active Wi-Fi/hotspot first. Scan QR #2 inside SageSend to pair; it points to the service on port {networkInfo?.port || 3000}.
                    </p>
                    <button
                      type="button"
                      onClick={onOpenCustomHotspot}
                      className="text-[11px] font-semibold underline text-[#111110] dark:text-[#F5F1E8] cursor-pointer"
                    >
                      Customize &amp; Share Across Devices
                    </button>
                  </div>
                </div>
              )}

              <div className="flex flex-col sm:flex-row items-center gap-5">
                {pairingMode === 'hotspot-lan' ? (
                  <div className="flex items-center gap-3 shrink-0">
                    <div className="flex flex-col items-center gap-1">
                      <QrCodeSvg value={wifiJoinPayload} isDark={isDark} size={112} />
                      <span className="text-[11px] font-medium text-[#6B675E] dark:text-[#9A958B]">
                        1. Join Wi-Fi
                      </span>
                    </div>
                    <div className="flex flex-col items-center gap-1">
                      <QrCodeSvg value={activeQrUrl} isDark={isDark} size={112} />
                      <span className="text-[11px] font-medium text-[#6B675E] dark:text-[#9A958B]">
                        2. Open SageSend
                      </span>
                    </div>
                  </div>
                ) : (
                  <QrCodeSvg value={activeQrUrl} isDark={isDark} size={136} />
                )}
                <div className="flex-1 min-w-0 space-y-3 text-center sm:text-left">
                  <div>
                    <div className="text-xs text-[#6B675E] dark:text-[#9A958B]">
                      {localDeviceName} {pairingMode === 'hotspot-lan' ? 'hotspot pair code' : 'pair code'}
                    </div>
                    <div className="font-mono-tabular text-3xl font-semibold tracking-widest text-[#111110] dark:text-[#F5F1E8] mt-0.5">
                      {formattedCode}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
                    <button
                      type="button"
                      onClick={() => handleCopy(localPairCode, 'code')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#D5CFC2] dark:border-[#262624] text-[#111110] dark:text-[#F5F1E8] hover:bg-[#EFEAE0] dark:hover:bg-[#141414] cursor-pointer"
                    >
                      {copiedCode ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedCode ? 'Copied Code' : 'Copy Code'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCopy(activeQrUrl, 'link')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#D5CFC2] dark:border-[#262624] text-[#111110] dark:text-[#F5F1E8] hover:bg-[#EFEAE0] dark:hover:bg-[#141414] cursor-pointer"
                    >
                      {copiedLink ? <Check className="w-3.5 h-3.5" /> : <Link2 className="w-3.5 h-3.5" />}
                      <span>{copiedLink ? 'Copied Link' : 'Copy Pair Link'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={onRegenerateCode}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#D5CFC2] dark:border-[#262624] text-[#111110] dark:text-[#F5F1E8] hover:bg-[#EFEAE0] dark:hover:bg-[#141414] cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>New Key</span>
                    </button>
                    {pairingMode === 'qr-code' && (
                      <a
                        href={`?pair=${localPairCode}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#D5CFC2] dark:border-[#262624] text-[#111110] dark:text-[#F5F1E8] hover:bg-[#EFEAE0] dark:hover:bg-[#141414]"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>Open Paired Tab</span>
                      </a>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Enter Partner Pair Code */}
          <form onSubmit={handleSubmit} className="space-y-2.5">
            <label className="block text-xs font-medium text-[#111110] dark:text-[#F5F1E8]">
              {pairingMode === 'bluetooth'
                ? 'Enter nearby device’s 6-digit BLE passkey'
                : pairingMode === 'hotspot-lan'
                ? 'Enter hotspot peer’s 6-digit code'
                : 'Or enter another device’s 6-digit code'}
            </label>
            <div className="flex flex-col sm:flex-row gap-2.5">
              <input
                type="text"
                inputMode="numeric"
                maxLength={7}
                value={partnerCode}
                onChange={(e) => setPartnerCode(e.target.value)}
                placeholder="Enter 6-digit key"
                className="flex-1 px-4 py-2.5 text-sm font-mono-tabular tracking-widest rounded-xl border border-[#E2DDD2] dark:border-[#1F1F1E] bg-[#F7F4ED] dark:bg-[#000000] text-[#111110] dark:text-[#F5F1E8] placeholder:text-[#9C968A] placeholder:tracking-normal focus:outline-none focus:border-[#0B0B0A] dark:focus:border-[#F5F1E8]"
              />
              <button
                type="submit"
                disabled={partnerCode.replace(/\D/g, '').length !== 6}
                className="px-5 py-2.5 text-xs font-semibold rounded-xl bg-[#0B0B0A] text-[#F7F4ED] dark:bg-[#F5F1E8] dark:text-[#000000] disabled:opacity-40 cursor-pointer whitespace-nowrap"
              >
                Pair Device
              </button>
            </div>
            {pairFeedback && (
              <p
                className={`text-xs ${
                  pairFeedback.tone === 'error'
                    ? 'text-[#B91C1C] dark:text-[#F87171]'
                    : pairFeedback.tone === 'success'
                    ? 'text-[#15803D] dark:text-[#4ADE80]'
                    : 'text-[#6B675E] dark:text-[#9A958B]'
                }`}
              >
                {pairFeedback.text}
              </p>
            )}
          </form>

          <div className="space-y-2.5 pt-2 border-t border-[#E2DDD1] dark:border-[#1F1F1E]">
            <div className="text-xs font-semibold text-[#111110] dark:text-[#F5F1E8]">
              Available devices to pair ({onlinePeers.length})
            </div>
            {onlinePeers.length === 0 ? (
              <p className="text-xs text-[#6B675E] dark:text-[#9A958B]">
                Open SageSend on the other device and connect it to this same server.
              </p>
            ) : (
              <div className="space-y-2">
                {onlinePeers.map((peer) => (
                  <div
                    key={peer.id}
                    className="flex items-center justify-between gap-3 p-3 rounded-xl border border-[#E2DDD2] dark:border-[#1F1F1E] bg-[#F7F4ED] dark:bg-[#000000]"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[#111110] dark:text-[#F5F1E8] truncate">
                        {peer.name}
                      </div>
                      <div className="text-[11px] text-[#6B675E] dark:text-[#9A958B]">
                        {peer.platform} · {peer.ip}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onSubmitPairCode(peer.pairCode, pairingMode)}
                      className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#0B0B0A] text-[#F7F4ED] dark:bg-[#F5F1E8] dark:text-[#000000] cursor-pointer whitespace-nowrap"
                    >
                      Request pairing
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Active Paired Devices */}
          <div className="space-y-2.5 pt-2 border-t border-[#E2DDD2] dark:border-[#1F1F1E]">
            <div className="text-xs font-semibold text-[#111110] dark:text-[#F5F1E8]">
              Paired Devices ({pairedPeers.length})
            </div>
            {pairedPeers.length === 0 ? (
              <p className="text-xs text-[#6B675E] dark:text-[#9A958B]">
                No paired devices yet. Pair once to unlock Contacts-Only visibility and instant targeting.
              </p>
            ) : (
              <div className="space-y-2">
                {pairedPeers.map((peer) => (
                  <div
                    key={peer.id}
                    className="flex items-center justify-between gap-3 p-3 rounded-xl border border-[#E2DDD2] dark:border-[#1F1F1E] bg-[#F7F4ED] dark:bg-[#000000]"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[#111110] dark:text-[#F5F1E8] truncate">
                        {peer.name}
                      </div>
                      <div className="text-[11px] font-mono-tabular text-[#6B675E] dark:text-[#9A958B]">
                        {peer.platform} · Code {peer.pairCode}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          onSelectTarget(peer.id);
                          onClose();
                        }}
                        className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#0B0B0A] text-[#F7F4ED] dark:bg-[#F5F1E8] dark:text-[#000000] cursor-pointer"
                      >
                        Select Target
                      </button>
                      <button
                        type="button"
                        onClick={() => onUnpairPeer(peer.id)}
                        aria-label={`Unpair ${peer.name}`}
                        className="p-1.5 rounded-lg border border-[#D5CFC2] dark:border-[#262624] text-[#6B675E] dark:text-[#9A958B] hover:text-[#B91C1C] dark:hover:text-[#F87171] cursor-pointer"
                      >
                        <Unlink className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}

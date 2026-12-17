import { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Copy,
  Download,
  Eye,
  EyeOff,
  QrCode,
  Radio,
  RefreshCw,
  Send,
  Shield,
  Smartphone,
  Sliders,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import {
  CustomHotspotConfig,
  HotspotBand,
  HotspotSecurity,
  NetworkInfo,
  TransportMode,
} from '../types/transfer';
import { TRANSPORT_SPECS } from '../utils/format';
import { QrCodeSvg } from './QrCodeSvg';

interface CustomHotspotModalProps {
  open: boolean;
  isDark: boolean;
  localDevice: {
    id: string;
    name: string;
    pairCode: string;
  };
  activeTransport: TransportMode;
  queuedFilesCount: number;
  myHotspot: CustomHotspotConfig;
  sharedHotspots: CustomHotspotConfig[];
  isSharingOwn: boolean;
  networkInfo: NetworkInfo | null;
  onClose: () => void;
  onSaveAndShare: (config: CustomHotspotConfig) => void;
  onStopSharing: () => void;
  onConnectToHotspot: (hotspot: CustomHotspotConfig) => void;
  onStartHotspotSend: (
    config: CustomHotspotConfig,
    profile: TransportMode,
    options: { encrypt: boolean; bundleAsZip: boolean },
    pickedFiles?: FileList
  ) => void;
}

type WizardStep = 1 | 2 | 3 | 4;

function generateRandomSsid(): string {
  const bytes = new Uint8Array(2);
  crypto.getRandomValues(bytes);
  const tag = Array.from(bytes, (b) => b.toString(16).toUpperCase().padStart(2, '0')).join('');
  return `SageSend-${tag}`;
}

export function generateHotspotPassphrase(length = 12): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => chars[b % chars.length]).join('');
}

function escapeWifiField(value: string): string {
  return value.replace(/([\\;,:"])/g, '\\$1');
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function buildWifiQrPayload(config: CustomHotspotConfig): string {
  const ssid = escapeWifiField(config.ssid.trim() || 'SageSend-Direct');
  const hiddenFlag = config.hidden ? 'H:true;' : '';
  if (config.security === 'nopass') {
    return `WIFI:T:nopass;S:${ssid};${hiddenFlag};`;
  }
  const secType = config.security === 'WPA3' ? 'SAE' : 'WPA';
  const pass = escapeWifiField(config.password);
  return `WIFI:T:${secType};S:${ssid};P:${pass};${hiddenFlag};`;
}

export function CustomHotspotModal({
  open,
  isDark,
  localDevice,
  activeTransport,
  queuedFilesCount,
  myHotspot,
  sharedHotspots,
  isSharingOwn,
  networkInfo,
  onClose,
  onSaveAndShare,
  onStopSharing,
  onConnectToHotspot,
  onStartHotspotSend,
}: CustomHotspotModalProps) {
  const filePickerRef = useRef<HTMLInputElement | null>(null);
  const [step, setStep] = useState<WizardStep>(1);
  const [ssid, setSsid] = useState(myHotspot.ssid);
  const [password, setPassword] = useState(myHotspot.password);
  const [security, setSecurity] = useState<HotspotSecurity>(myHotspot.security);
  const [hidden, setHidden] = useState(myHotspot.hidden);
  const [band, setBand] = useState<HotspotBand>(myHotspot.band);
  const [hostIp, setHostIp] = useState(myHotspot.hostIp);
  const [phoneOs, setPhoneOs] = useState<'android' | 'ios'>('android');
  const [phoneHotspotActive, setPhoneHotspotActive] = useState<boolean>(
    Boolean(myHotspot.phoneHotspotActive)
  );
  const [sendingProfile, setSendingProfile] = useState<TransportMode>(
    myHotspot.sendingProfile || activeTransport
  );
  const [encryptSend, setEncryptSend] = useState(false);
  const [bundleZipSend, setBundleZipSend] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [inspectingRemote, setInspectingRemote] = useState<CustomHotspotConfig | null>(null);
  const [copiedState, setCopiedState] = useState<string | null>(null);
  const [statusNote, setStatusNote] = useState<string | null>(null);

  const coordinatorUrl =
    networkInfo?.lanUrls?.[0] || networkInfo?.origin || '';
  const coordinatorAddress = (() => {
    try {
      return new URL(coordinatorUrl).host;
    } catch {
      return '';
    }
  })();

  useEffect(() => {
    if (open) {
      setStep(1);
      setSsid(myHotspot.ssid);
      setPassword(myHotspot.password);
      setSecurity(myHotspot.security);
      setHidden(myHotspot.hidden);
      setBand(myHotspot.band);
      setHostIp(coordinatorAddress || myHotspot.hostIp);
      setPhoneHotspotActive(Boolean(myHotspot.phoneHotspotActive));
      setSendingProfile(myHotspot.sendingProfile || activeTransport);
      setInspectingRemote(null);
      setStatusNote(null);
    }
  }, [open, myHotspot, activeTransport, coordinatorAddress]);

  useEffect(() => {
    if (open && coordinatorAddress && !inspectingRemote) {
      setHostIp(coordinatorAddress);
    }
  }, [open, coordinatorAddress, inspectingRemote]);

  if (!open) return null;

  const trimmedSsid = ssid.trim();
  const cleanHost =
    hostIp.trim().replace(/^https?:\/\//, '').replace(/\/+$/, '') || coordinatorAddress;
  const passwordValid = security === 'nopass' || password.length >= 8;
  const canSave = trimmedSsid.length >= 1 && passwordValid;

  const draftConfig: CustomHotspotConfig = {
    ownerPeerId: localDevice.id,
    ownerName: localDevice.name,
    pairCode: localDevice.pairCode,
    ssid: trimmedSsid || 'SageSend-Direct',
    password: security === 'nopass' ? '' : password,
    security,
    hidden,
    band,
    hostIp: cleanHost,
    sendingProfile,
    phoneHotspotActive,
  };

  const previewConfig = inspectingRemote || draftConfig;
  const previewPairCode = previewConfig.pairCode || localDevice.pairCode;
  const wifiQr = buildWifiQrPayload(previewConfig);
  const previewServerUrl = inspectingRemote
    ? (/^https?:\/\//.test(previewConfig.hostIp)
        ? previewConfig.hostIp
        : `http://${previewConfig.hostIp}`)
    : coordinatorUrl || `http://${cleanHost}`;
  const connectUrl = `sagesend://pair?server=${encodeURIComponent(
    previewServerUrl
  )}&code=${encodeURIComponent(previewPairCode)}`;
  const remoteHotspots = sharedHotspots.filter((h) => h.ownerPeerId !== localDevice.id);

  const handleTogglePhoneHotspot = (nextActive: boolean, os: 'android' | 'ios' = phoneOs) => {
    setPhoneHotspotActive(nextActive);
    setPhoneOs(os);
    if (nextActive) {
      if (coordinatorAddress) setHostIp(coordinatorAddress);
      setStatusNote(
        `${os === 'ios' ? 'iPhone' : 'Android'} hotspot profile selected. Turn on the hotspot in system settings and make sure its SSID/password match this profile. SageSend uses the coordinator service address, not the hotspot gateway.`
      );
    }
  };

  const handleCopy = async (text: string, id: string, note?: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedState(id);
      if (note) setStatusNote(note);
      window.setTimeout(() => setCopiedState((prev) => (prev === id ? null : prev)), 1800);
    } catch {
      // Ignore clipboard denial
    }
  };

  const handleDownloadMobileConfig = () => {
    const profileUuid = crypto.randomUUID().toUpperCase();
    const wifiUuid = crypto.randomUUID().toUpperCase();
    const encryptionBlock =
      previewConfig.security === 'nopass'
        ? '      <key>EncryptionType</key>\n      <string>None</string>'
        : `      <key>EncryptionType</key>\n      <string>WPA</string>\n      <key>Password</key>\n      <string>${escapeXml(previewConfig.password)}</string>`;

    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>PayloadContent</key>
  <array>
    <dict>
      <key>AutoJoin</key>
      <true/>
      <key>HIDDEN_NETWORK</key>
      <${previewConfig.hidden ? 'true' : 'false'}/>
      <key>PayloadDescription</key>
      <string>SageSend Shared Hotspot Wi-Fi Profile</string>
      <key>PayloadDisplayName</key>
      <string>${escapeXml(previewConfig.ssid)}</string>
      <key>PayloadIdentifier</key>
      <string>com.sagesend.wifi.${wifiUuid}</string>
      <key>PayloadType</key>
      <string>com.apple.wifi.managed</string>
      <key>PayloadUUID</key>
      <string>${wifiUuid}</string>
      <key>PayloadVersion</key>
      <integer>1</integer>
      <key>SSID_STR</key>
      <string>${escapeXml(previewConfig.ssid)}</string>
${encryptionBlock}
    </dict>
  </array>
  <key>PayloadDisplayName</key>
  <string>SageSend Hotspot (${escapeXml(previewConfig.ssid)})</string>
  <key>PayloadIdentifier</key>
  <string>com.sagesend.profile.${profileUuid}</string>
  <key>PayloadType</key>
  <string>Configuration</string>
  <key>PayloadUUID</key>
  <string>${profileUuid}</string>
  <key>PayloadVersion</key>
  <integer>1</integer>
</dict>
</plist>`;

    const blob = new Blob([xml], { type: 'application/x-apple-aspen-config' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${previewConfig.ssid.replace(/[^a-zA-Z0-9_-]/g, '_')}.mobileconfig`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    setStatusNote(`Downloaded iOS/macOS Wi-Fi profile for ${previewConfig.ssid}.`);
  };

  const presets = (networkInfo?.lanUrls || []).map((url, index) => {
    try {
      return { label: `Coordinator ${index + 1}`, host: new URL(url).host };
    } catch {
      return null;
    }
  }).filter((preset): preset is { label: string; host: string } => preset !== null);

  const nmcliCommand =
    previewConfig.security === 'nopass'
      ? `nmcli dev wifi connect "${previewConfig.ssid}"`
      : `nmcli dev wifi connect "${previewConfig.ssid}" password "${previewConfig.password}"`;

  const stepsMeta = [
    { id: 1 as WizardStep, title: 'Phone & Hotspot', Icon: Smartphone },
    { id: 2 as WizardStep, title: 'Sending Profile', Icon: Sliders },
    { id: 3 as WizardStep, title: 'Connect Devices', Icon: QrCode },
    { id: 4 as WizardStep, title: 'Start Sending', Icon: Send },
  ];

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#000000]/55 backdrop-blur-xs">
        <motion.div
          initial={{ opacity: 0, y: 12, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 8, scale: 0.98 }}
          transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
          className="w-full max-w-2xl rounded-2xl border border-[#E2DDD2] dark:border-[#262624] bg-[#FAF8F3] dark:bg-[#0A0A0A] p-6 space-y-5 shadow-xl max-h-[92vh] overflow-y-auto"
        >
          {/* Modal Header */}
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="font-display text-xl font-semibold text-[#111110] dark:text-[#F5F1E8]">
                Custom Hotspot · Phone &amp; Sending Profile
              </h2>
              <p className="text-xs text-[#6B675E] dark:text-[#9A958B] mt-0.5">
                Step {step} of 4 · Configure your phone hotspot, choose a sending profile, connect both devices, and send.
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close custom hotspot setup"
              className="p-1.5 rounded-lg border border-[#E2DDD2] dark:border-[#1F1F1E] text-[#6B675E] dark:text-[#9A958B] hover:text-[#111110] dark:hover:text-[#F5F1E8] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* 4-Step Interactive Progress Navigation */}
          <nav
            aria-label="Hotspot setup steps"
            className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 p-1.5 rounded-xl border border-[#E2DDD2] dark:border-[#1F1F1E] bg-[#EFEAE0] dark:bg-[#000000]"
          >
            {stepsMeta.map(({ id, title, Icon }) => {
              const active = step === id;
              const completed = step > id;
              const blocked = id > 1 && !canSave;
              return (
                <button
                  key={id}
                  type="button"
                  disabled={blocked}
                  onClick={() => setStep(id)}
                  className={`flex items-center gap-2 px-3 py-2 rounded-lg text-left transition-colors cursor-pointer disabled:opacity-45 ${
                    active
                      ? 'bg-[#0B0B0A] text-[#F7F4ED] dark:bg-[#F5F1E8] dark:text-[#000000]'
                      : 'text-[#6B675E] dark:text-[#9A958B] hover:text-[#111110] dark:hover:text-[#F5F1E8]'
                  }`}
                >
                  <span
                    className={`w-5 h-5 rounded-md flex items-center justify-center text-[11px] font-mono-tabular font-semibold shrink-0 border ${
                      active
                        ? 'border-current'
                        : completed
                        ? 'border-[#15803D] text-[#15803D] dark:border-[#4ADE80] dark:text-[#4ADE80]'
                        : 'border-[#D5CFC2] dark:border-[#262624]'
                    }`}
                  >
                    {completed ? <Check className="w-3 h-3" /> : id}
                  </span>
                  <div className="min-w-0">
                    <div className="text-[11px] font-semibold truncate flex items-center gap-1">
                      <Icon className="w-3 h-3 shrink-0" />
                      <span className="truncate">{title}</span>
                    </div>
                  </div>
                </button>
              );
            })}
          </nav>

          {/* Step Body */}
          <AnimatePresence mode="wait">
            {step === 1 && (
              <motion.div
                key="step-1"
                initial={{ opacity: 0, x: 8 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -8 }}
                transition={{ duration: 0.14 }}
                className="p-4 rounded-2xl border border-[#E2DDD2] dark:border-[#1F1F1E] bg-[#F7F4ED] dark:bg-[#000000] space-y-4"
              >
                {/* Select a phone hotspot profile */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#E2DDD2] dark:border-[#1F1F1E]">
                  <div>
                    <div className="text-xs font-semibold text-[#111110] dark:text-[#F5F1E8]">
                      Phone hotspot setup
                    </div>
                    <p className="text-[11px] text-[#6B675E] dark:text-[#9A958B] mt-0.5">
                      Turn on the hotspot in phone system settings. This desktop app cannot enable it directly.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <div className="inline-flex p-1 rounded-xl border border-[#E2DDD2] dark:border-[#1F1F1E] bg-[#EFEAE0] dark:bg-[#0A0A0A]">
                      {(['android', 'ios'] as const).map((os) => (
                        <button
                          key={os}
                          type="button"
                          onClick={() => handleTogglePhoneHotspot(true, os)}
                          className={`px-2.5 py-1 text-[11px] font-semibold rounded-lg cursor-pointer ${
                            phoneOs === os && phoneHotspotActive
                              ? 'bg-[#0B0B0A] text-[#F7F4ED] dark:bg-[#F5F1E8] dark:text-[#000000]'
                              : 'text-[#6B675E] dark:text-[#9A958B]'
                          }`}
                        >
                          {os === 'ios' ? 'iPhone' : 'Android'}
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={() => handleTogglePhoneHotspot(!phoneHotspotActive)}
                      className={`px-3 py-1.5 text-xs font-semibold rounded-xl border transition-colors cursor-pointer whitespace-nowrap ${
                        phoneHotspotActive
                          ? 'bg-[#15803D] text-white border-[#15803D]'
                          : 'border-[#D5CFC2] dark:border-[#262624] text-[#111110] dark:text-[#F5F1E8] hover:bg-[#EFEAE0] dark:hover:bg-[#141414]'
                      }`}
                    >
                      {phoneHotspotActive ? 'Confirmed On' : 'I turned it on'}
                    </button>
                  </div>
                </div>

                {/* Custom SSID */}
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-[11px] font-medium text-[#6B675E] dark:text-[#9A958B]">
                      Hotspot Name (SSID)
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setSsid(generateRandomSsid());
                        setInspectingRemote(null);
                      }}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-[#111110] dark:text-[#F5F1E8] hover:underline cursor-pointer"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>Random SSID</span>
                    </button>
                  </div>
                  <input
                    type="text"
                    maxLength={32}
                    value={ssid}
                    onChange={(e) => {
                      setSsid(e.target.value);
                      setInspectingRemote(null);
                    }}
                    placeholder="SageSend-Studio5G"
                    className="w-full px-3 py-2 text-xs rounded-xl border border-[#E2DDD2] dark:border-[#1F1F1E] bg-[#FAF8F3] dark:bg-[#0A0A0A] text-[#111110] dark:text-[#F5F1E8] focus:outline-none focus:border-[#0B0B0A] dark:focus:border-[#F5F1E8]"
                  />
                </div>

                {/* Security & Band */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-medium text-[#6B675E] dark:text-[#9A958B] mb-1">
                      Security Protocol
                    </label>
                    <div className="grid grid-cols-3 gap-1 p-1 rounded-xl border border-[#E2DDD2] dark:border-[#1F1F1E] bg-[#EFEAE0] dark:bg-[#0A0A0A]">
                      {(
                        [
                          { id: 'WPA', label: 'WPA2' },
                          { id: 'WPA3', label: 'WPA3' },
                          { id: 'nopass', label: 'Open' },
                        ] as const
                      ).map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            setSecurity(item.id);
                            setInspectingRemote(null);
                          }}
                          className={`py-1.5 text-[11px] font-semibold rounded-lg transition-colors cursor-pointer ${
                            security === item.id
                              ? 'bg-[#0B0B0A] text-[#F7F4ED] dark:bg-[#F5F1E8] dark:text-[#000000]'
                              : 'text-[#6B675E] dark:text-[#9A958B]'
                          }`}
                        >
                          {item.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-[#6B675E] dark:text-[#9A958B] mb-1">
                      Wi-Fi Band
                    </label>
                    <div className="grid grid-cols-2 gap-1 p-1 rounded-xl border border-[#E2DDD2] dark:border-[#1F1F1E] bg-[#EFEAE0] dark:bg-[#0A0A0A]">
                      {(['5GHz', '2.4GHz'] as const).map((b) => (
                        <button
                          key={b}
                          type="button"
                          onClick={() => {
                            setBand(b);
                            setInspectingRemote(null);
                          }}
                          className={`py-1.5 text-[11px] font-semibold rounded-lg transition-colors cursor-pointer ${
                            band === b
                              ? 'bg-[#0B0B0A] text-[#F7F4ED] dark:bg-[#F5F1E8] dark:text-[#000000]'
                              : 'text-[#6B675E] dark:text-[#9A958B]'
                          }`}
                        >
                          {b}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Password */}
                {security !== 'nopass' && (
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-[11px] font-medium text-[#6B675E] dark:text-[#9A958B]">
                        Hotspot Password (min 8 chars)
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          setPassword(generateHotspotPassphrase(12));
                          setShowPassword(true);
                          setInspectingRemote(null);
                        }}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-[#111110] dark:text-[#F5F1E8] hover:underline cursor-pointer"
                      >
                        <Shield className="w-3 h-3" />
                        <span>Generate Strong Key</span>
                      </button>
                    </div>
                    <div className="relative">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        maxLength={63}
                        value={password}
                        onChange={(e) => {
                          setPassword(e.target.value);
                          setInspectingRemote(null);
                        }}
                        placeholder="At least 8 characters"
                        className="w-full pl-3 pr-9 py-2 text-xs font-mono-tabular rounded-xl border border-[#E2DDD2] dark:border-[#1F1F1E] bg-[#FAF8F3] dark:bg-[#0A0A0A] text-[#111110] dark:text-[#F5F1E8] focus:outline-none focus:border-[#0B0B0A] dark:focus:border-[#F5F1E8]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#6B675E] dark:text-[#9A958B] cursor-pointer"
                      >
                        {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                    {!passwordValid && (
                      <p className="text-[11px] text-[#B91C1C] dark:text-[#F87171] mt-1">
                        WPA2/WPA3 requires at least 8 characters, or switch Security to Open.
                      </p>
                    )}
                  </div>
                )}

                {/* Coordinator service address */}
                <div className="space-y-2">
                  <label className="block text-[11px] font-medium text-[#6B675E] dark:text-[#9A958B]">
                    SageSend coordinator address (service host:port)
                  </label>
                  <input
                    type="text"
                    value={hostIp}
                    onChange={(e) => {
                      setHostIp(e.target.value);
                      setInspectingRemote(null);
                    }}
                    placeholder={coordinatorAddress || 'desktop-LAN-IP:3000'}
                    className="w-full px-3 py-2 text-xs font-mono-tabular rounded-xl border border-[#E2DDD2] dark:border-[#1F1F1E] bg-[#FAF8F3] dark:bg-[#0A0A0A] text-[#111110] dark:text-[#F5F1E8] focus:outline-none focus:border-[#0B0B0A] dark:focus:border-[#F5F1E8]"
                  />
                  <div className="flex flex-wrap items-center gap-1.5">
                    {presets.map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => {
                          setHostIp(preset.host);
                          setInspectingRemote(null);
                        }}
                        className="px-2.5 py-1 text-[11px] font-medium rounded-lg border border-[#D5CFC2] dark:border-[#262624] text-[#6B675E] dark:text-[#9A958B] hover:text-[#111110] dark:hover:text-[#F5F1E8] hover:bg-[#EFEAE0] dark:hover:bg-[#141414] cursor-pointer"
                      >
                        {preset.label}: <span className="font-mono-tabular">{preset.host}</span>
                      </button>
                    ))}
                  </div>
                  <p className="text-[11px] text-[#6B675E] dark:text-[#9A958B]">
                    Use a reachable SageSend server address, usually port {networkInfo?.port || 3000}. Hotspot gateway IPs are not the coordinator.
                  </p>
                </div>

                <label className="inline-flex items-center gap-2 text-xs text-[#6B675E] dark:text-[#9A958B] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={hidden}
                    onChange={(e) => {
                      setHidden(e.target.checked);
                      setInspectingRemote(null);
                    }}
                  />
                  <span>Hidden SSID broadcast (include H:true in Wi-Fi QR)</span>
                </label>
              </motion.div>
            )}

            {step === 2 && (
              <motion.div
                key="step-2"
                initial={{ opacity: 0, x: 8 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -8 }}
                transition={{ duration: 0.14 }}
                className="p-4 rounded-2xl border border-[#E2DDD2] dark:border-[#1F1F1E] bg-[#F7F4ED] dark:bg-[#000000] space-y-4"
              >
                <div>
                  <div className="text-xs font-semibold text-[#111110] dark:text-[#F5F1E8]">
                    Choose Sending Profile
                  </div>
                  <p className="text-[11px] text-[#6B675E] dark:text-[#9A958B] mt-0.5">
                    Select the transport protocol and encryption options used when your hotspot sends files.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {(Object.keys(TRANSPORT_SPECS) as TransportMode[]).map((modeKey) => {
                    const spec = TRANSPORT_SPECS[modeKey];
                    const selected = sendingProfile === modeKey;
                    return (
                      <button
                        key={modeKey}
                        type="button"
                        onClick={() => {
                          setSendingProfile(modeKey);
                          setInspectingRemote(null);
                        }}
                        className={`text-left p-3.5 rounded-xl border transition-colors cursor-pointer ${
                          selected
                            ? 'bg-[#0B0B0A] text-[#F7F4ED] border-[#0B0B0A] dark:bg-[#F5F1E8] dark:text-[#000000] dark:border-[#F5F1E8]'
                            : 'bg-[#FAF8F3] text-[#111110] border-[#E2DDD2] dark:bg-[#0A0A0A] dark:text-[#F5F1E8] dark:border-[#1F1F1E]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold">{spec.label}</span>
                          <span
                            className={`text-[11px] font-mono-tabular ${
                              selected ? 'text-[#D6D0C4] dark:text-[#47453F]' : 'text-[#6B675E] dark:text-[#9A958B]'
                            }`}
                          >
                            {spec.shortLabel}
                          </span>
                        </div>
                        <p
                          className={`text-[11px] mt-1 ${
                            selected ? 'text-[#D6D0C4] dark:text-[#47453F]' : 'text-[#6B675E] dark:text-[#9A958B]'
                          }`}
                        >
                          {spec.protocol}
                        </p>
                      </button>
                    );
                  })}
                </div>

                <div className="p-3.5 rounded-xl border border-[#E2DDD2] dark:border-[#1F1F1E] bg-[#FAF8F3] dark:bg-[#0A0A0A] space-y-2.5">
                  <div className="text-xs font-semibold text-[#111110] dark:text-[#F5F1E8]">
                    Security &amp; Packaging Options
                  </div>
                  <div className="flex flex-col sm:flex-row sm:items-center gap-4">
                    <label className="inline-flex items-center gap-2 text-xs text-[#111110] dark:text-[#F5F1E8] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={encryptSend}
                        onChange={(e) => {
                          setEncryptSend(e.target.checked);
                          if (e.target.checked) setBundleZipSend(false);
                        }}
                      />
                      <span>AES-256-GCM Zero-Knowledge E2EE</span>
                    </label>
                    <label className="inline-flex items-center gap-2 text-xs text-[#111110] dark:text-[#F5F1E8] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={bundleZipSend}
                        disabled={encryptSend}
                        onChange={(e) => setBundleZipSend(e.target.checked)}
                      />
                      <span>Streaming .zip Bundle (multi-file)</span>
                    </label>
                  </div>
                </div>
              </motion.div>
            )}

            {step === 3 && (
              <motion.div
                key="step-3"
                initial={{ opacity: 0, x: 8 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -8 }}
                transition={{ duration: 0.14 }}
                className="space-y-4"
              >
                <div className="p-4 rounded-2xl border border-[#E2DDD2] dark:border-[#1F1F1E] bg-[#F7F4ED] dark:bg-[#000000] space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-semibold text-[#111110] dark:text-[#F5F1E8]">
                        {inspectingRemote
                          ? `Peer Hotspot · ${inspectingRemote.ownerName}`
                          : `2-Step Hotspot Connect (${previewConfig.ssid})`}
                      </div>
                      <div className="text-[11px] font-mono-tabular text-[#6B675E] dark:text-[#9A958B]">
                        {previewServerUrl.replace(/^https?:\/\//, '').replace(/\/+$/, '')} · {previewConfig.band} · {previewConfig.security === 'nopass' ? 'Open' : previewConfig.security}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {inspectingRemote && (
                        <button
                          type="button"
                          onClick={() => setInspectingRemote(null)}
                          className="text-[11px] underline text-[#6B675E] dark:text-[#9A958B] cursor-pointer"
                        >
                          Back to mine
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={!canSave}
                        onClick={() => {
                          onSaveAndShare(draftConfig);
                          setInspectingRemote(null);
                          setStatusNote(`Published "${draftConfig.ssid}" to all connected SageSend devices.`);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl bg-[#0B0B0A] text-[#F7F4ED] dark:bg-[#F5F1E8] dark:text-[#000000] cursor-pointer"
                      >
                        <Radio className="w-3.5 h-3.5" />
                        <span>{isSharingOwn ? 'Sync Updated Profile' : 'Share to Devices'}</span>
                      </button>
                      {isSharingOwn && (
                        <button
                          type="button"
                          onClick={() => {
                            onStopSharing();
                            setPhoneHotspotActive(false);
                            setStatusNote('Stopped broadcasting custom hotspot.');
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-xl border border-[#D5CFC2] dark:border-[#262624] text-[#111110] dark:text-[#F5F1E8] cursor-pointer"
                        >
                          <WifiOff className="w-3.5 h-3.5" />
                          <span>Stop</span>
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row items-center gap-5">
                    <div className="flex items-center gap-4 shrink-0">
                      <div className="flex flex-col items-center gap-1">
                        <QrCodeSvg value={wifiQr} isDark={isDark} size={116} />
                        <span className="text-[11px] font-medium text-[#111110] dark:text-[#F5F1E8]">
                          1. Join Wi-Fi
                        </span>
                      </div>
                      <div className="flex flex-col items-center gap-1">
                        <QrCodeSvg value={connectUrl} isDark={isDark} size={116} />
                        <span className="text-[11px] font-medium text-[#111110] dark:text-[#F5F1E8]">
                          2. Pair &amp; Open
                        </span>
                      </div>
                    </div>

                    <div className="flex-1 min-w-0 space-y-2.5 w-full">
                      <div className="text-xs text-[#6B675E] dark:text-[#9A958B] space-y-1">
                        <div>
                          URL: <span className="font-mono-tabular text-[#111110] dark:text-[#F5F1E8] break-all">{connectUrl}</span>
                        </div>
                        {previewConfig.security !== 'nopass' && previewConfig.password && (
                          <div>
                            Passphrase: <span className="font-mono-tabular text-[#111110] dark:text-[#F5F1E8]">{previewConfig.password}</span>
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            handleCopy(
                              `SSID: ${previewConfig.ssid}\nSecurity: ${previewConfig.security}\nPassword: ${
                                previewConfig.security === 'nopass' ? '(Open)' : previewConfig.password
                              }\nProfile: ${TRANSPORT_SPECS[previewConfig.sendingProfile || 'lan-wifi'].label}\nSageSend URL: ${connectUrl}`,
                              'creds',
                              'Copied hotspot credentials & pair URL.'
                            )
                          }
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#D5CFC2] dark:border-[#262624] text-[#111110] dark:text-[#F5F1E8] hover:bg-[#EFEAE0] dark:hover:bg-[#141414] cursor-pointer"
                        >
                          {copiedState === 'creds' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                          <span>{copiedState === 'creds' ? 'Copied Details' : 'Copy Details'}</span>
                        </button>

                        <button
                          type="button"
                          onClick={handleDownloadMobileConfig}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#D5CFC2] dark:border-[#262624] text-[#111110] dark:text-[#F5F1E8] hover:bg-[#EFEAE0] dark:hover:bg-[#141414] cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Apple .mobileconfig</span>
                        </button>
                      </div>

                      <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border border-[#E2DDD2] dark:border-[#1F1F1E] bg-[#FAF8F3] dark:bg-[#0A0A0A]">
                        <code className="text-[10px] font-mono-tabular text-[#6B675E] dark:text-[#9A958B] truncate">
                          {nmcliCommand}
                        </code>
                        <button
                          type="button"
                          onClick={() => handleCopy(nmcliCommand, 'cli', 'Copied Linux/CLI Wi-Fi connect command.')}
                          className="text-[11px] font-medium text-[#111110] dark:text-[#F5F1E8] shrink-0 cursor-pointer"
                        >
                          {copiedState === 'cli' ? 'Copied' : 'CLI'}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Shared Hotspots From Other Devices */}
                <div className="p-4 rounded-2xl border border-[#E2DDD2] dark:border-[#1F1F1E] bg-[#F7F4ED] dark:bg-[#000000] space-y-2.5">
                  <div className="text-xs font-semibold text-[#111110] dark:text-[#F5F1E8]">
                    Custom Hotspots From Nearby Devices ({remoteHotspots.length})
                  </div>
                  {remoteHotspots.length === 0 ? (
                    <p className="text-xs text-[#6B675E] dark:text-[#9A958B]">
                      No remote device has shared a hotspot yet. Click “Share to Devices” above on either device to sync live.
                    </p>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {remoteHotspots.map((hotspot) => (
                        <div
                          key={hotspot.ownerPeerId || hotspot.ssid}
                          className="flex items-center justify-between gap-2 p-2.5 rounded-xl border border-[#E2DDD2] dark:border-[#1F1F1E] bg-[#FAF8F3] dark:bg-[#0A0A0A]"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 text-xs font-semibold text-[#111110] dark:text-[#F5F1E8] truncate">
                              <Wifi className="w-3.5 h-3.5 shrink-0" />
                              <span className="truncate">{hotspot.ssid}</span>
                            </div>
                            <div className="text-[11px] font-mono-tabular text-[#6B675E] dark:text-[#9A958B] truncate">
                              {hotspot.ownerName} · {hotspot.hostIp}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => setInspectingRemote(hotspot)}
                              className="px-2 py-1 text-[11px] rounded-lg border border-[#D5CFC2] dark:border-[#262624] text-[#111110] dark:text-[#F5F1E8] cursor-pointer"
                            >
                              QR
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                onConnectToHotspot(hotspot);
                                setInspectingRemote(hotspot);
                                setStatusNote(
                                  `Join "${hotspot.ssid}" in system Wi-Fi settings. SageSend will connect after both devices are online on the same coordinator.`,
                                );
                                if (window.sagesendDesktop) {
                                  void window.sagesendDesktop
                                    .openNetworkSettings()
                                    .catch((error: unknown) => {
                                      setStatusNote(
                                        error instanceof Error
                                          ? error.message
                                          : 'Open Wi-Fi settings and join this network manually.',
                                      );
                                    });
                                }
                              }}
                              className="px-2.5 py-1 text-[11px] font-semibold rounded-lg bg-[#0B0B0A] text-[#F7F4ED] dark:bg-[#F5F1E8] dark:text-[#000000] cursor-pointer"
                            >
                              Join Wi-Fi
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </motion.div>
            )}

            {step === 4 && (
              <motion.div
                key="step-4"
                initial={{ opacity: 0, x: 8 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -8 }}
                transition={{ duration: 0.14 }}
                className="p-4 rounded-2xl border border-[#E2DDD2] dark:border-[#1F1F1E] bg-[#F7F4ED] dark:bg-[#000000] space-y-4"
              >
                <div>
                  <div className="text-xs font-semibold text-[#111110] dark:text-[#F5F1E8]">
                    Review &amp; Start Sending
                  </div>
                  <p className="text-[11px] text-[#6B675E] dark:text-[#9A958B] mt-0.5">
                    Confirm your hotspot settings and sending profile to publish and start streaming immediately.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="p-3 rounded-xl border border-[#E2DDD2] dark:border-[#1F1F1E] bg-[#FAF8F3] dark:bg-[#0A0A0A] space-y-1">
                    <div className="text-[11px] text-[#6B675E] dark:text-[#9A958B]">Hotspot Network</div>
                    <div className="font-semibold text-[#111110] dark:text-[#F5F1E8]">{draftConfig.ssid}</div>
                    <div className="font-mono-tabular text-[11px] text-[#6B675E] dark:text-[#9A958B]">
                      {cleanHost} · {band} · {security === 'nopass' ? 'Open' : security}
                    </div>
                  </div>
                  <div className="p-3 rounded-xl border border-[#E2DDD2] dark:border-[#1F1F1E] bg-[#FAF8F3] dark:bg-[#0A0A0A] space-y-1">
                    <div className="text-[11px] text-[#6B675E] dark:text-[#9A958B]">Sending Profile</div>
                    <div className="font-semibold text-[#111110] dark:text-[#F5F1E8]">
                      {TRANSPORT_SPECS[sendingProfile].label}
                    </div>
                    <div className="text-[11px] text-[#6B675E] dark:text-[#9A958B]">
                      {encryptSend ? 'AES-256-GCM E2EE' : bundleZipSend ? 'Streaming .zip Bundle' : 'Direct Chunked Stream'}
                    </div>
                  </div>
                </div>

                <input
                  ref={filePickerRef}
                  type="file"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files?.length) {
                      onStartHotspotSend(
                        { ...draftConfig, phoneHotspotActive: true, sendingProfile },
                        sendingProfile,
                        { encrypt: encryptSend, bundleAsZip: bundleZipSend },
                        e.target.files
                      );
                    }
                    e.target.value = '';
                  }}
                />

                <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
                  <button
                    type="button"
                    disabled={!canSave}
                    onClick={() => {
                      setPhoneHotspotActive(true);
                      if (queuedFilesCount > 0) {
                        onStartHotspotSend(
                          { ...draftConfig, phoneHotspotActive: true, sendingProfile },
                          sendingProfile,
                          { encrypt: encryptSend, bundleAsZip: bundleZipSend }
                        );
                      } else {
                        filePickerRef.current?.click();
                      }
                    }}
                    className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-xl bg-[#0B0B0A] text-[#F7F4ED] dark:bg-[#F5F1E8] dark:text-[#000000] disabled:opacity-40 cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>
                      {queuedFilesCount > 0
                        ? `Use Profile & Start Sending (${queuedFilesCount} files)`
                        : 'Pick Files & Start Hotspot Send'}
                    </span>
                  </button>

                  <button
                    type="button"
                    disabled={!canSave}
                    onClick={() => {
                      onSaveAndShare({ ...draftConfig, phoneHotspotActive: true, sendingProfile });
                      setPhoneHotspotActive(true);
                      setStatusNote(`Saved & shared "${draftConfig.ssid}" with connected devices.`);
                    }}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-medium rounded-xl border border-[#D5CFC2] dark:border-[#262624] text-[#111110] dark:text-[#F5F1E8] hover:bg-[#EFEAE0] dark:hover:bg-[#141414] cursor-pointer"
                  >
                    <Radio className="w-3.5 h-3.5" />
                    <span>Save &amp; Share Only</span>
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {statusNote && (
            <p className="text-xs text-[#15803D] dark:text-[#4ADE80]">{statusNote}</p>
          )}

          {/* Step Wizard Footer Controls */}
          <div className="flex items-center justify-between pt-2 border-t border-[#E2DDD2] dark:border-[#1F1F1E]">
            <button
              type="button"
              disabled={step === 1}
              onClick={() => setStep((s) => Math.max(1, s - 1) as WizardStep)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-xl border border-[#D5CFC2] dark:border-[#262624] text-[#111110] dark:text-[#F5F1E8] disabled:opacity-35 hover:bg-[#EFEAE0] dark:hover:bg-[#141414] cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back</span>
            </button>

            <div className="text-[11px] font-mono-tabular text-[#6B675E] dark:text-[#9A958B]">
              Step {step} / 4
            </div>

            {step < 4 ? (
              <button
                type="button"
                disabled={!canSave}
                onClick={() => setStep((s) => Math.min(4, s + 1) as WizardStep)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-xl bg-[#0B0B0A] text-[#F7F4ED] dark:bg-[#F5F1E8] dark:text-[#000000] disabled:opacity-40 cursor-pointer"
              >
                <span>Next: {stepsMeta[step].title}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            ) : (
              <button
                type="button"
                onClick={onClose}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-xl border border-[#D5CFC2] dark:border-[#262624] text-[#111110] dark:text-[#F5F1E8] hover:bg-[#EFEAE0] dark:hover:bg-[#141414] cursor-pointer"
              >
                <span>Done</span>
              </button>
            )}
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}

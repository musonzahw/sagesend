import { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Copy,
  Eye,
  EyeOff,
  QrCode,
  Radio,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import {
  CustomHotspotConfig,
  HotspotSecurity,
  TransportMode,
} from '../types/transfer';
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
  myHotspot: CustomHotspotConfig;
  sharedHotspots: CustomHotspotConfig[];
  isSharingOwn: boolean;
  onClose: () => void;
  onSaveAndShare: (config: CustomHotspotConfig) => Promise<void>;
  onStopSharing: () => Promise<void>;
  onConnectToHotspot: (hotspot: CustomHotspotConfig) => void;
}

type WizardStep = 1 | 2;

function escapeWifiField(value: string): string {
  return value.replace(/([\\;,:"])/g, '\\$1');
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
  myHotspot,
  sharedHotspots,
  isSharingOwn,
  onClose,
  onSaveAndShare,
  onStopSharing,
  onConnectToHotspot,
}: CustomHotspotModalProps) {
  const [step, setStep] = useState<WizardStep>(1);
  const [ssid, setSsid] = useState(myHotspot.ssid);
  const [password, setPassword] = useState(myHotspot.password);
  const [security, setSecurity] = useState<HotspotSecurity>(myHotspot.security);
  const [phoneHotspotActive, setPhoneHotspotActive] = useState<boolean>(
    Boolean(myHotspot.phoneHotspotActive)
  );
  const [showPassword, setShowPassword] = useState(false);
  const [inspectingRemote, setInspectingRemote] = useState<CustomHotspotConfig | null>(null);
  const [copiedState, setCopiedState] = useState<string | null>(null);
  const [statusNote, setStatusNote] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setStep(1);
      setSsid(myHotspot.ssid);
      setPassword(myHotspot.password);
      setSecurity(myHotspot.security);
      setPhoneHotspotActive(Boolean(myHotspot.phoneHotspotActive));
      setInspectingRemote(null);
      setStatusNote(null);
    }
  }, [open]);

  if (!open) return null;

  const trimmedSsid = ssid.trim();
  const passwordValid = security === 'nopass' || password.length >= 8;
  const canSave = trimmedSsid.length >= 1 && passwordValid;

  const draftConfig: CustomHotspotConfig = {
    ownerPeerId: localDevice.id,
    ownerName: localDevice.name,
    pairCode: localDevice.pairCode,
    ssid: trimmedSsid || 'SageSend-Direct',
    password: security === 'nopass' ? '' : password,
    security,
    hidden: myHotspot.hidden,
    band: myHotspot.band,
    hostIp: myHotspot.hostIp,
    sendingProfile: activeTransport,
    phoneHotspotActive,
  };

  const previewConfig = inspectingRemote || draftConfig;
  const wifiQr = buildWifiQrPayload(previewConfig);
  const remoteHotspots = sharedHotspots.filter((h) => h.ownerPeerId !== localDevice.id);

  const handleTogglePhoneHotspot = (nextActive: boolean) => {
    setPhoneHotspotActive(nextActive);
    if (nextActive) setStatusNote('Hotspot marked active. Check that the SSID and password match your phone settings.');
  };

  const handleCopy = async (text: string, id: string, note?: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedState(id);
      if (note) setStatusNote(note);
      window.setTimeout(() => setCopiedState((prev) => (prev === id ? null : prev)), 1800);
    } catch (error) {
      setStatusNote(
        error instanceof Error ? error.message : 'Could not copy Wi-Fi details.',
      );
    }
  };

  const stepsMeta = [
    { id: 1 as WizardStep, title: 'My Wi-Fi', Icon: Wifi },
    { id: 2 as WizardStep, title: 'Connect Devices', Icon: QrCode },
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
                Share a Wi-Fi hotspot
              </h2>
              <p className="text-xs text-[#6B675E] dark:text-[#9A958B] mt-0.5">
                Step {step === 1 ? 1 : 2} of 2 · Share Wi-Fi details, then connect devices.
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

          {/* Two simple actions */}
          <nav
            aria-label="Hotspot setup steps"
            className="grid grid-cols-2 gap-1.5 p-1.5 rounded-xl border border-[#E2DDD2] dark:border-[#1F1F1E] bg-[#EFEAE0] dark:bg-[#000000]"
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
                <div className="rounded-xl border border-[#E2DDD2] dark:border-[#1F1F1E] bg-[#FAF8F3] dark:bg-[#0A0A0A] p-3 space-y-2">
                  <p className="text-xs font-semibold text-[#111110] dark:text-[#F5F1E8]">
                    First, turn on Personal Hotspot on your phone
                  </p>
                  <p className="text-[11px] text-[#6B675E] dark:text-[#9A958B]">
                    This desktop app cannot create a phone hotspot. Enter the exact Wi-Fi name and password shown in your phone settings.
                  </p>
                  <label className="inline-flex items-center gap-2 text-xs text-[#111110] dark:text-[#F5F1E8]">
                    <input
                      type="checkbox"
                      checked={phoneHotspotActive}
                      onChange={(event) => handleTogglePhoneHotspot(event.target.checked)}
                    />
                    <span>I turned on the hotspot</span>
                  </label>
                </div>

                {/* Custom SSID */}
                <div>
                  <label className="block text-[11px] font-medium text-[#6B675E] dark:text-[#9A958B] mb-1">
                    Exact Wi-Fi name
                  </label>
                  <input
                    type="text"
                    maxLength={32}
                    value={ssid}
                    onChange={(e) => {
                      setSsid(e.target.value);
                      setInspectingRemote(null);
                    }}
                    placeholder="The exact name from phone hotspot settings"
                    className="w-full px-3 py-2 text-xs rounded-xl border border-[#E2DDD2] dark:border-[#1F1F1E] bg-[#FAF8F3] dark:bg-[#0A0A0A] text-[#111110] dark:text-[#F5F1E8] focus:outline-none focus:border-[#0B0B0A] dark:focus:border-[#F5F1E8]"
                  />
                </div>

                <label className="block text-[11px] font-medium text-[#6B675E] dark:text-[#9A958B]">
                  Hotspot security
                  <select
                    value={security}
                    onChange={(event) => {
                      setSecurity(event.target.value as HotspotSecurity);
                      setInspectingRemote(null);
                    }}
                    className="mt-1 w-full px-3 py-2 text-xs rounded-xl border border-[#E2DDD2] dark:border-[#1F1F1E] bg-[#FAF8F3] dark:bg-[#0A0A0A] text-[#111110] dark:text-[#F5F1E8]"
                  >
                    <option value="WPA">WPA2 (recommended)</option>
                    <option value="WPA3">WPA3</option>
                    <option value="nopass">Open network</option>
                  </select>
                </label>

                {/* Password */}
                {security !== 'nopass' && (
                  <div>
                    <label className="block text-[11px] font-medium text-[#6B675E] dark:text-[#9A958B] mb-1">
                      Exact Wi-Fi password
                    </label>
                    <div className="relative">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        maxLength={63}
                        value={password}
                        onChange={(e) => {
                          setPassword(e.target.value);
                          setInspectingRemote(null);
                        }}
                        placeholder="The password from phone hotspot settings"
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

                <p className="text-[11px] text-[#6B675E] dark:text-[#9A958B]">
                  Hotspot sharing is separate from SageSend pairing. After sharing, use Pair Devices to connect the apps.
                </p>
              </motion.div>
            )}

            {step === 2 && (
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
                          ? `Wi-Fi from ${inspectingRemote.ownerName}`
                          : 'Share my Wi-Fi'}
                      </div>
                      <div className="text-[11px] font-mono-tabular text-[#6B675E] dark:text-[#9A958B]">
                        {previewConfig.ssid} · {previewConfig.security === 'nopass' ? 'Open network' : previewConfig.security}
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
                      {!inspectingRemote && (
                        <button
                          type="button"
                          disabled={!canSave}
                          onClick={async () => {
                            try {
                              await onSaveAndShare(draftConfig);
                              setStatusNote(
                                `Published "${draftConfig.ssid}" to the SageSend coordinator.`,
                              );
                            } catch (error) {
                              setStatusNote(
                                error instanceof Error
                                  ? error.message
                                  : 'Could not publish this hotspot profile.',
                              );
                            }
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl bg-[#0B0B0A] text-[#F7F4ED] dark:bg-[#F5F1E8] dark:text-[#000000] cursor-pointer"
                        >
                          <Radio className="w-3.5 h-3.5" />
                          <span>{isSharingOwn ? 'Update shared Wi-Fi' : 'Share Wi-Fi'}</span>
                        </button>
                      )}
                      {isSharingOwn && !inspectingRemote && (
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await onStopSharing();
                              setStatusNote(
                                'Stopped sharing the profile. Your phone hotspot remains on.',
                              );
                            } catch (error) {
                              setStatusNote(
                                error instanceof Error ? error.message : 'Could not stop sharing.',
                              );
                            }
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-xl border border-[#D5CFC2] dark:border-[#262624] text-[#111110] dark:text-[#F5F1E8] cursor-pointer"
                        >
                          <WifiOff className="w-3.5 h-3.5" />
                          <span>Stop sharing</span>
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row items-center gap-5">
                    <div className="flex items-center gap-4 shrink-0">
                      <div className="flex flex-col items-center gap-1">
                        <QrCodeSvg value={wifiQr} isDark={isDark} size={116} />
                        <span className="text-[11px] font-medium text-[#111110] dark:text-[#F5F1E8]">
                          Wi-Fi QR
                        </span>
                      </div>
                    </div>

                    <div className="flex-1 min-w-0 space-y-2.5 w-full">
                      <p className="text-xs text-[#6B675E] dark:text-[#9A958B]">
                        Scan this Wi-Fi QR with the phone camera or Wi-Fi settings. To pair the apps afterward, open Pair Devices and scan the separate SageSend pairing QR.
                      </p>
                      {previewConfig.security !== 'nopass' && previewConfig.password && (
                        <div className="text-xs text-[#6B675E] dark:text-[#9A958B]">
                          Password: <span className="font-mono-tabular text-[#111110] dark:text-[#F5F1E8]">{previewConfig.password}</span>
                        </div>
                      )}
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            handleCopy(
                              `SSID: ${previewConfig.ssid}\nSecurity: ${previewConfig.security}\nPassword: ${
                                previewConfig.security === 'nopass' ? '(Open)' : previewConfig.password
                              }`,
                              'creds',
                              'Copied Wi-Fi name and password.'
                            )
                          }
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#D5CFC2] dark:border-[#262624] text-[#111110] dark:text-[#F5F1E8] hover:bg-[#EFEAE0] dark:hover:bg-[#141414] cursor-pointer"
                        >
                          {copiedState === 'creds' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                          <span>{copiedState === 'creds' ? 'Copied Wi-Fi details' : 'Copy Wi-Fi details'}</span>
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Shared Hotspots From Other Devices */}
                <div className="p-4 rounded-2xl border border-[#E2DDD2] dark:border-[#1F1F1E] bg-[#F7F4ED] dark:bg-[#000000] space-y-2.5">
                  <div className="text-xs font-semibold text-[#111110] dark:text-[#F5F1E8]">
                    Wi-Fi Profiles Shared by Other Devices ({remoteHotspots.length})
                  </div>
                  {remoteHotspots.length === 0 ? (
                    <p className="text-xs text-[#6B675E] dark:text-[#9A958B]">
                      No shared Wi-Fi profile is visible. Both apps must connect to the same SageSend coordinator first, then the hotspot owner can share its Wi-Fi details here.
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

          </AnimatePresence>

          {statusNote && (
            <p className="text-xs text-[#6B675E] dark:text-[#9A958B]">{statusNote}</p>
          )}

          {/* Step Wizard Footer Controls */}
          <div className="flex items-center justify-between pt-2 border-t border-[#E2DDD2] dark:border-[#1F1F1E]">
            <button
              type="button"
              disabled={step === 1}
              onClick={() => setStep(1)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-xl border border-[#D5CFC2] dark:border-[#262624] text-[#111110] dark:text-[#F5F1E8] disabled:opacity-35 hover:bg-[#EFEAE0] dark:hover:bg-[#141414] cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back</span>
            </button>

            <div className="text-[11px] font-mono-tabular text-[#6B675E] dark:text-[#9A958B]">
              Step {step} / 2
            </div>

            {step === 1 ? (
              <button
                type="button"
                disabled={!canSave}
                onClick={() => setStep(2)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-xl bg-[#0B0B0A] text-[#F7F4ED] dark:bg-[#F5F1E8] dark:text-[#000000] disabled:opacity-40 cursor-pointer"
              >
                <span>Next: Connect Devices</span>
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

import { useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Archive,
  Bluetooth,
  Check,
  Copy,
  Download,
  Eye,
  File as FileIcon,
  FolderSync,
  FolderUp,
  Globe,
  HardDrive,
  Laptop,
  Link2,
  Lock,
  Mic,
  Pause,
  Play,
  QrCode,
  Radio,
  Send,
  ShieldCheck,
  Smartphone,
  Square,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  Wifi,
  X,
  Zap,
} from 'lucide-react';
import {
  ActiveTransfer,
  NetworkInfo,
  PeerDevice,
  PlatformKind,
  QueuedFile,
  TransportMode,
  VisibilityMode,
} from '../types/transfer';
import { formatBytes, formatDuration, TRANSPORT_SPECS } from '../utils/format';
import { QrCodeSvg } from './QrCodeSvg';
import { PreviewTarget } from './MediaPreviewModal';

interface DirectoryPickerHandle {
  name: string;
  values(): AsyncIterable<{
    kind: 'file' | 'directory';
    name: string;
    getFile?: () => Promise<File>;
  }>;
}

export interface TransferStartOptions {
  pin: string;
  maxDownloads: number;
  expiresInMinutes: number;
  encrypt: boolean;
  passphrase: string;
  bundleAsZip: boolean;
}

interface RadarWorkspaceProps {
  isDark: boolean;
  localDevice: {
    id: string;
    name: string;
    platform: PlatformKind;
    transport: TransportMode;
    visibility: VisibilityMode;
    pairCode: string;
  };
  onUpdateLocalDevice: (patch: Partial<{
    name: string;
    platform: PlatformKind;
    transport: TransportMode;
    visibility: VisibilityMode;
  }>) => void;
  onOpenPairModal: () => void;
  onOpenHotspotModal: () => void;
  sharedHotspotsCount?: number;
  isSharingHotspot?: boolean;
  peers: PeerDevice[];
  selectedTargetIds: string[];
  onPeerTap: (peer: PeerDevice) => void;
  onToggleTarget: (targetId: string) => void;
  queuedFiles: QueuedFile[];
  onAddFiles: (files: FileList | File[]) => void;
  onRemoveQueuedFile: (id: string) => void;
  onClearQueue: () => void;
  transfers: ActiveTransfer[];
  onStartTransfer: (options: TransferStartOptions) => void;
  onAutoBeamFiles: (files: File[], options: TransferStartOptions) => void;
  onPauseTransfer: (id: string) => void;
  onResumeTransfer: (id: string) => void;
  onCancelTransfer: (id: string) => void;
  onPreview: (target: PreviewTarget) => void;
  networkInfo: NetworkInfo | null;
  wsConnected: boolean;
  rttMs: number | null;
  chimeEnabled: boolean;
  onToggleChime: () => void;
}

function PlatformIcon({ platform, className = 'w-4 h-4' }: { platform: PlatformKind; className?: string }) {
  if (platform === 'iOS' || platform === 'Android') {
    return <Smartphone className={className} />;
  }
  return <Laptop className={className} />;
}

function TransportIcon({ mode, className = 'w-4 h-4' }: { mode: TransportMode; className?: string }) {
  switch (mode) {
    case 'lan-wifi':
      return <Wifi className={className} />;
    case 'wifi-http':
      return <Globe className={className} />;
    case 'bluetooth':
      return <Bluetooth className={className} />;
    case 'hybrid':
      return <Zap className={className} />;
  }
}

export function RadarWorkspace({
  isDark,
  localDevice,
  onUpdateLocalDevice,
  onOpenPairModal,
  onOpenHotspotModal,
  sharedHotspotsCount = 0,
  isSharingHotspot = false,
  peers,
  selectedTargetIds,
  onPeerTap,
  onToggleTarget,
  queuedFiles,
  onAddFiles,
  onRemoveQueuedFile,
  onClearQueue,
  transfers,
  onStartTransfer,
  onAutoBeamFiles,
  onPauseTransfer,
  onResumeTransfer,
  onCancelTransfer,
  onPreview,
  networkInfo,
  wsConnected,
  rttMs,
  chimeEnabled,
  onToggleChime,
}: RadarWorkspaceProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [draftName, setDraftName] = useState(localDevice.name);

  // Security & Delivery Options
  const [pin, setPin] = useState('');
  const [maxDownloads, setMaxDownloads] = useState(10);
  const [expiresInMinutes, setExpiresInMinutes] = useState(60);
  const [encrypt, setEncrypt] = useState(false);
  const [passphrase, setPassphrase] = useState('');
  const [bundleAsZip, setBundleAsZip] = useState(false);

  // UI Utility State
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [qrTransferId, setQrTransferId] = useState<string | null>(null);
  const [pasteToast, setPasteToast] = useState<string | null>(null);

  // Voice Note Recorder State
  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const recordChunksRef = useRef<BlobPart[]>([]);
  const recordTimerRef = useRef<number | null>(null);

  // Live Watch Folder State
  const [watchFolderName, setWatchFolderName] = useState<string | null>(null);
  const [watchStatus, setWatchStatus] = useState<string | null>(null);
  const watchHandleRef = useRef<DirectoryPickerHandle | null>(null);
  const seenWatchFilesRef = useRef<Set<string>>(new Set());

  const remotePeers = peers.filter((p) => p.id !== localDevice.id);
  const activeSpec = TRANSPORT_SPECS[localDevice.transport];
  const totalQueuedBytes = queuedFiles.reduce((sum, f) => sum + f.size, 0);

  const selectedPeers = remotePeers.filter((p) => selectedTargetIds.includes(p.id));
  const isHttpVaultTarget = selectedPeers.length === 0 || selectedTargetIds.includes('http-vault');

  const targetLabel = isHttpVaultTarget
    ? 'Local HTTP URL & QR Vault'
    : selectedPeers.length === 1
    ? `${selectedPeers[0].name} (${selectedPeers[0].platform})`
    : `${selectedPeers.length} peers · Multi-Peer Broadcast`;

  // Per-peer live progress map for individual radar progress rings
  const progressByPeer = useMemo(() => {
    const map = new Map<string, number>();
    for (const tr of transfers) {
      if (tr.peerId && (tr.status === 'uploading' || tr.status === 'assembling' || tr.status === 'awaiting-accept')) {
        const current = map.get(tr.peerId);
        if (current === undefined || tr.progress > current) {
          map.set(tr.peerId, tr.progress);
        }
      }
    }
    return map;
  }, [transfers]);

  // 1. Paste-Anywhere Screenshot Auto-Detect
  useEffect(() => {
    const handlePaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditable =
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);

      const items = e.clipboardData?.items;
      if (!items) return;

      const pastedImages: File[] = [];
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (item.kind === 'file' && item.type.startsWith('image/')) {
          const blob = item.getAsFile();
          if (blob) {
            const ext = item.type.split('/')[1]?.replace(/[^a-z0-9]/gi, '') || 'png';
            const stamp = new Date().toISOString().slice(11, 19).replace(/:/g, '');
            const namedFile =
              blob.name && blob.name !== 'image.png'
                ? blob
                : new File([blob], `screenshot-${stamp}.${ext}`, { type: item.type });
            pastedImages.push(namedFile);
          }
        }
      }

      if (pastedImages.length > 0) {
        if (!isEditable) e.preventDefault();
        onAddFiles(pastedImages);
        setPasteToast(`Queued ${pastedImages.length} pasted ${pastedImages.length === 1 ? 'image' : 'images'}`);
        window.setTimeout(() => setPasteToast(null), 2600);
      }
    };

    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [onAddFiles]);

  // Cleanup recorder on unmount
  useEffect(() => {
    return () => {
      if (recordTimerRef.current) window.clearInterval(recordTimerRef.current);
      mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  // 5. Watch Folder Polling Loop
  const currentOptionsRef = useRef<TransferStartOptions>({
    pin,
    maxDownloads,
    expiresInMinutes,
    encrypt,
    passphrase,
    bundleAsZip: false,
  });
  currentOptionsRef.current = {
    pin,
    maxDownloads,
    expiresInMinutes,
    encrypt,
    passphrase: passphrase.trim() || localDevice.pairCode,
    bundleAsZip: false,
  };

  useEffect(() => {
    if (!watchFolderName || !watchHandleRef.current) return;

    const timer = window.setInterval(async () => {
      const dir = watchHandleRef.current;
      if (!dir) return;
      try {
        const freshFiles: File[] = [];
        for await (const entry of dir.values()) {
          if (entry.kind === 'file' && entry.getFile) {
            const f = await entry.getFile();
            const sig = `${f.name}:${f.size}:${f.lastModified}`;
            if (!seenWatchFilesRef.current.has(sig)) {
              seenWatchFilesRef.current.add(sig);
              freshFiles.push(f);
            }
          }
        }
        if (freshFiles.length > 0) {
          setWatchStatus(`Auto-beamed ${freshFiles.length} new file(s) from ${dir.name}`);
          onAutoBeamFiles(freshFiles, currentOptionsRef.current);
        }
      } catch {
        setWatchStatus('Watch folder access interrupted.');
        setWatchFolderName(null);
        watchHandleRef.current = null;
      }
    }, 2500);

    return () => window.clearInterval(timer);
  }, [watchFolderName, onAutoBeamFiles]);

  const handleToggleWatchFolder = async () => {
    if (watchFolderName) {
      setWatchFolderName(null);
      watchHandleRef.current = null;
      seenWatchFilesRef.current.clear();
      setWatchStatus('Watch folder stopped.');
      return;
    }

    const picker = (window as unknown as { showDirectoryPicker?: () => Promise<DirectoryPickerHandle> })
      .showDirectoryPicker;
    if (!picker) {
      setWatchStatus('Directory picker requires Chromium desktop or HTTPS context. Use Folder upload instead.');
      return;
    }

    try {
      const handle = await picker();
      const baseline = new Set<string>();
      for await (const entry of handle.values()) {
        if (entry.kind === 'file' && entry.getFile) {
          const f = await entry.getFile();
          baseline.add(`${f.name}:${f.size}:${f.lastModified}`);
        }
      }
      seenWatchFilesRef.current = baseline;
      watchHandleRef.current = handle;
      setWatchFolderName(handle.name);
      setWatchStatus(`Watching "${handle.name}" (${baseline.size} existing). Any new file auto-beams immediately.`);
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      setWatchStatus(
        err instanceof Error
          ? `Folder watch blocked: ${err.message}`
          : 'Could not open watch folder in this frame.'
      );
    }
  };

  // Hold-to-Record / Click-to-Record Voice Memo
  const startVoiceRecording = async () => {
    if (isRecording) return;
    setVoiceError(null);
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setVoiceError('Microphone recording is unavailable in this browser.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      const mimeType = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : '';
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      recordChunksRef.current = [];

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) recordChunksRef.current.push(ev.data);
      };

      recorder.onstop = () => {
        if (recordTimerRef.current) {
          window.clearInterval(recordTimerRef.current);
          recordTimerRef.current = null;
        }
        stream.getTracks().forEach((t) => t.stop());
        mediaStreamRef.current = null;
        setIsRecording(false);
        setRecordSeconds(0);

        if (recordChunksRef.current.length > 0) {
          const type = recorder.mimeType || 'audio/webm';
          const ext = type.includes('mp4') ? 'm4a' : 'webm';
          const blob = new Blob(recordChunksRef.current, { type });
          if (blob.size > 0) {
            const stamp = new Date().toISOString().slice(11, 19).replace(/:/g, '');
            const voiceFile = new File([blob], `voice-note-${stamp}.${ext}`, { type });
            onAddFiles([voiceFile]);
            setPasteToast('Voice note queued');
            window.setTimeout(() => setPasteToast(null), 2200);
          }
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
      setRecordSeconds(0);
      recordTimerRef.current = window.setInterval(() => {
        setRecordSeconds((s) => s + 1);
      }, 1000);
    } catch (err) {
      setVoiceError(err instanceof Error ? err.message : 'Microphone permission denied.');
    }
  };

  const stopVoiceRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
  };

  const commitName = () => {
    const cleaned = draftName.trim().slice(0, 32);
    if (cleaned) {
      onUpdateLocalDevice({ name: cleaned });
    } else {
      setDraftName(localDevice.name);
    }
    setEditingName(false);
  };

  const handleCopy = async (text: string, id: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
    } catch {
      // Fallback ignored
    }
  };

  const formattedPairCode = `${localDevice.pairCode.slice(0, 3)} ${localDevice.pairCode.slice(3)}`;
  const activeQrTransfer = transfers.find((t) => t.id === qrTransferId && t.downloadUrl);

  return (
    <div className="space-y-8">
      {/* Workspace Control Strip */}
      <section className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-6 border-b border-[#E2DDD2] dark:border-[#1F1F1E]">
        <div className="space-y-1.5">
          <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-[#111110] dark:text-[#F5F1E8] text-balance">
            Unified local &amp; proximity file transfer
          </h1>
          <p className="text-sm text-[#6B675E] dark:text-[#9A958B] max-w-2xl">
            Private LAN streaming, Wi-Fi HTTP URLs, Bluetooth handoff, and client-side E2EE in one zero-cloud workspace.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          {/* Chime Toggle */}
          <button
            type="button"
            onClick={onToggleChime}
            title={chimeEnabled ? 'Mute notification chimes' : 'Enable notification chimes'}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-xl border border-[#E2DDD2] dark:border-[#1F1F1E] bg-[#EFEAE0] dark:bg-[#0A0A0A] text-[#111110] dark:text-[#F5F1E8] hover:opacity-85 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
          >
            {chimeEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
            <span>{chimeEnabled ? 'Chime On' : 'Muted'}</span>
          </button>

          {/* Visibility segmented control */}
          <div
            role="group"
            aria-label="Device visibility"
            className="inline-flex items-center p-1 rounded-xl border border-[#E2DDD2] dark:border-[#1F1F1E] bg-[#EFEAE0] dark:bg-[#0A0A0A]"
          >
            {(['everyone', 'contacts', 'hidden'] as VisibilityMode[]).map((vis) => {
              const active = localDevice.visibility === vis;
              return (
                <button
                  key={vis}
                  type="button"
                  onClick={() => onUpdateLocalDevice({ visibility: vis })}
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg capitalize transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-[#0B0B0A] text-[#F7F4ED] dark:bg-[#F5F1E8] dark:text-[#000000] shadow-xs'
                      : 'text-[#6B675E] dark:text-[#9A958B] hover:text-[#111110] dark:hover:text-[#F5F1E8]'
                  }`}
                >
                  {vis}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={onOpenHotspotModal}
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-xl border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              isSharingHotspot || sharedHotspotsCount > 0
                ? 'border-[#0B0B0A] dark:border-[#F5F1E8] bg-[#EFEAE0] dark:bg-[#141414] text-[#111110] dark:text-[#F5F1E8]'
                : 'border-[#E2DDD2] dark:border-[#1F1F1E] bg-[#EFEAE0] dark:bg-[#0A0A0A] text-[#111110] dark:text-[#F5F1E8] hover:opacity-85'
            }`}
          >
            <Wifi className="w-3.5 h-3.5" />
            <span>
              {sharedHotspotsCount > 0
                ? `Hotspot · ${sharedHotspotsCount} Ready`
                : isSharingHotspot
                ? 'Hotspot · Live'
                : 'Custom Hotspot'}
            </span>
          </button>

          <button
            type="button"
            onClick={onOpenPairModal}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-xl bg-[#0B0B0A] text-[#F7F4ED] hover:bg-[#232320] dark:bg-[#F5F1E8] dark:text-[#000000] dark:hover:bg-[#E7E0D0] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <QrCode className="w-3.5 h-3.5" />
            <span>Pair Device · {formattedPairCode}</span>
          </button>
        </div>
      </section>

      {/* Transport Mode Selector */}
      <section aria-label="Transport mode" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {(Object.keys(TRANSPORT_SPECS) as TransportMode[]).map((modeKey) => {
          const spec = TRANSPORT_SPECS[modeKey];
          const isSelected = localDevice.transport === modeKey;
          return (
            <motion.button
              key={modeKey}
              type="button"
              whileTap={{ scale: 0.985 }}
              onClick={() => onUpdateLocalDevice({ transport: modeKey })}
              className={`text-left p-4 rounded-2xl border transition-all duration-150 cursor-pointer ${
                isSelected
                  ? 'bg-[#0B0B0A] text-[#F7F4ED] border-[#0B0B0A] dark:bg-[#F5F1E8] dark:text-[#000000] dark:border-[#F5F1E8]'
                  : 'bg-[#FAF8F3] text-[#111110] border-[#E2DDD2] hover:border-[#BDB5A6] dark:bg-[#0A0A0A] dark:text-[#F5F1E8] dark:border-[#1F1F1E] dark:hover:border-[#3A3A38]'
              }`}
            >
              <div className="flex items-center justify-between gap-2 mb-2">
                <span className="inline-flex items-center gap-2 text-sm font-semibold whitespace-nowrap">
                  <TransportIcon mode={modeKey} className="w-4 h-4 shrink-0" />
                  {spec.label}
                </span>
                <span
                  className={`font-mono-tabular text-[11px] whitespace-nowrap ${
                    isSelected
                      ? 'text-[#D6D0C4] dark:text-[#47453F]'
                      : 'text-[#6B675E] dark:text-[#9A958B]'
                  }`}
                >
                  {spec.shortLabel}
                </span>
              </div>
              <p
                className={`text-xs leading-relaxed ${
                  isSelected
                    ? 'text-[#D6D0C4] dark:text-[#3A3833]'
                    : 'text-[#6B675E] dark:text-[#9A958B]'
                }`}
              >
                {spec.protocol}
              </p>
            </motion.button>
          );
        })}
      </section>

      {/* Main 2-Column Interactive Workspace */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Left Column: Proximity Discovery Radar */}
        <div className="lg:col-span-6 flex flex-col justify-between p-6 rounded-2xl border border-[#E2DDD2] dark:border-[#1F1F1E] bg-[#FAF8F3] dark:bg-[#0A0A0A]">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div>
              <h2 className="font-display text-lg font-semibold text-[#111110] dark:text-[#F5F1E8]">
                Nearby Radar
              </h2>
              <div className="flex flex-wrap items-center gap-2 text-xs text-[#6B675E] dark:text-[#9A958B] mt-0.5">
                <span>{wsConnected ? 'Discovery active' : 'Reconnecting'}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono-tabular">
                  {remotePeers.length} {remotePeers.length === 1 ? 'peer' : 'peers'} nearby
                </span>
                {selectedPeers.length > 1 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-medium text-[#111110] dark:text-[#F5F1E8]">
                      {selectedPeers.length} selected for broadcast
                    </span>
                  </>
                )}
                {rttMs !== null && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-tabular">{rttMs} ms RTT</span>
                  </>
                )}
              </div>
            </div>

            {/* Editable Local Device Name */}
            <div className="flex items-center gap-2">
              {editingName ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    commitName();
                  }}
                  className="flex items-center gap-1.5"
                >
                  <input
                    type="text"
                    value={draftName}
                    onChange={(e) => setDraftName(e.target.value)}
                    onBlur={commitName}
                    autoFocus
                    className="w-36 px-2.5 py-1 text-xs rounded-lg border border-[#BDB5A6] dark:border-[#333330] bg-[#FFFFFF] dark:bg-[#121212] text-[#111110] dark:text-[#F5F1E8] focus:outline-none"
                  />
                </form>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setDraftName(localDevice.name);
                    setEditingName(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#E2DDD2] dark:border-[#1F1F1E] text-[#111110] dark:text-[#F5F1E8] hover:bg-[#EFEAE0] dark:hover:bg-[#141414] transition-colors cursor-pointer"
                  title="Rename this device"
                >
                  <PlatformIcon platform={localDevice.platform} className="w-3.5 h-3.5" />
                  <span className="truncate max-w-[140px]">{localDevice.name}</span>
                </button>
              )}
            </div>
          </div>

          {/* Interactive Radial Radar Canvas */}
          <div className="relative flex items-center justify-center my-4 min-h-[320px] sm:min-h-[360px] overflow-hidden rounded-2xl border border-[#E2DDD2] dark:border-[#1F1F1E] bg-[#F7F4ED] dark:bg-[#000000]">
            {/* Concentric Calibration Rings */}
            <div className="pointer-events-none absolute w-[308px] h-[308px] rounded-full border border-[#E2DDD2] dark:border-[#1F1F1E]" />
            <div className="pointer-events-none absolute w-[224px] h-[224px] rounded-full border border-[#E2DDD2] dark:border-[#1F1F1E]" />
            <div className="pointer-events-none absolute w-[124px] h-[124px] rounded-full border border-[#D5CFC2] dark:border-[#292926]" />

            {/* Crosshair Axes */}
            <div className="pointer-events-none absolute w-[308px] h-px bg-[#E2DDD2]/65 dark:bg-[#1F1F1E]/75" />
            <div className="pointer-events-none absolute h-[308px] w-px bg-[#E2DDD2]/65 dark:bg-[#1F1F1E]/75" />

            {/* Pulsating & Flowing Radar Layers when Visible */}
            {localDevice.visibility !== 'hidden' && (
              <>
                <div className="pointer-events-none absolute w-[274px] h-[274px] rounded-full border border-dashed border-[#111110]/20 dark:border-[#F5F1E8]/20 animate-radar-orbit" />

                <div
                  className="pointer-events-none absolute w-[308px] h-[308px] rounded-full animate-radar-sweep"
                  style={{
                    background: isDark
                      ? 'conic-gradient(from 0deg, rgba(245, 241, 232, 0.16) 0deg, rgba(245, 241, 232, 0.04) 48deg, transparent 92deg, transparent 360deg)'
                      : 'conic-gradient(from 0deg, rgba(11, 11, 10, 0.11) 0deg, rgba(11, 11, 10, 0.03) 48deg, transparent 92deg, transparent 360deg)',
                  }}
                >
                  <div className="absolute left-1/2 top-0 h-1/2 w-[1.5px] -translate-x-1/2 bg-gradient-to-b from-[#0B0B0A]/45 to-transparent dark:from-[#F5F1E8]/55 dark:to-transparent" />
                </div>

                <div className="pointer-events-none absolute w-[312px] h-[312px] rounded-full border border-[#0B0B0A]/25 dark:border-[#F5F1E8]/30 bg-[#0B0B0A]/[0.025] dark:bg-[#F5F1E8]/[0.03] animate-radar-ring-1" />
                <div className="pointer-events-none absolute w-[312px] h-[312px] rounded-full border border-[#0B0B0A]/20 dark:border-[#F5F1E8]/24 bg-[#0B0B0A]/[0.02] dark:bg-[#F5F1E8]/[0.025] animate-radar-ring-2" />
                <div className="pointer-events-none absolute w-[312px] h-[312px] rounded-full border border-[#0B0B0A]/15 dark:border-[#F5F1E8]/18 bg-[#0B0B0A]/[0.015] dark:bg-[#F5F1E8]/[0.02] animate-radar-ring-3" />
              </>
            )}

            {/* Multi-Peer Flowing Vector Beams */}
            {remotePeers.length > 0 && selectedPeers.length > 0 && (
              <svg
                className="pointer-events-none absolute w-[340px] h-[340px] z-10"
                viewBox="-170 -170 340 340"
                aria-hidden="true"
              >
                {selectedPeers.map((sp) => {
                  const idx = remotePeers.findIndex((p) => p.id === sp.id);
                  if (idx === -1) return null;
                  const angle = (idx / Math.max(remotePeers.length, 1)) * 2 * Math.PI - Math.PI / 2;
                  const radius = 115;
                  const px = Math.cos(angle) * radius;
                  const py = Math.sin(angle) * radius;
                  return (
                    <line
                      key={sp.id}
                      x1="0"
                      y1="0"
                      x2={px}
                      y2={py}
                      stroke={isDark ? '#F5F1E8' : '#0B0B0A'}
                      strokeOpacity="0.45"
                      strokeWidth="1.75"
                      strokeDasharray="6 6"
                      strokeLinecap="round"
                      className="animate-radar-beam"
                    />
                  );
                })}
              </svg>
            )}

            {/* Center Node: This Device */}
            <div className="relative z-10 flex flex-col items-center text-center">
              <div
                className={`w-14 h-14 rounded-2xl bg-[#0B0B0A] text-[#F7F4ED] dark:bg-[#F5F1E8] dark:text-[#000000] flex items-center justify-center shadow-sm ${
                  localDevice.visibility !== 'hidden' ? 'animate-radar-core' : 'opacity-65'
                }`}
              >
                <Radio className="w-6 h-6" />
              </div>
              <span className="mt-2 text-xs font-semibold text-[#111110] dark:text-[#F5F1E8]">
                This Device
              </span>
              <span className="text-[11px] text-[#6B675E] dark:text-[#9A958B]">
                {localDevice.visibility === 'hidden' ? 'Invisible' : activeSpec.shortLabel}
              </span>
            </div>

            {/* Discovered Live Peers on Orbital Ring with Individual Progress Rings */}
            {remotePeers.map((peer, idx) => {
              const angle = (idx / Math.max(remotePeers.length, 1)) * 2 * Math.PI - Math.PI / 2;
              const radius = 115;
              const x = Math.cos(angle) * radius;
              const y = Math.sin(angle) * radius;
              const selected = selectedTargetIds.includes(peer.id);
              const peerProg = progressByPeer.get(peer.id);
              const circumference = 2 * Math.PI * 30;
              const dashOffset =
                peerProg !== undefined ? circumference * (1 - Math.min(100, peerProg) / 100) : circumference;

              return (
                <motion.button
                  key={peer.id}
                  type="button"
                  initial={{ opacity: 0, scale: 0.85, x, y }}
                  animate={{
                    opacity: 1,
                    scale: 1,
                    x,
                    y: [y - 2, y + 2, y - 2],
                  }}
                  transition={{
                    opacity: { duration: 0.2 },
                    scale: { duration: 0.2 },
                    x: { duration: 0.25 },
                    y: { duration: 3.2 + (idx % 3) * 0.6, repeat: Infinity, ease: 'easeInOut' },
                  }}
                  whileTap={{ scale: 0.94 }}
                  onClick={() => onPeerTap(peer)}
                  className={`absolute z-20 flex flex-col items-center gap-1 p-2 rounded-xl border transition-colors cursor-pointer ${
                    selected
                      ? 'bg-[#0B0B0A] text-[#F7F4ED] border-[#0B0B0A] dark:bg-[#F5F1E8] dark:text-[#000000] dark:border-[#F5F1E8] shadow-md'
                      : 'bg-[#FAF8F3] text-[#111110] border-[#D5CFC2] hover:border-[#111110] dark:bg-[#0A0A0A] dark:text-[#F5F1E8] dark:border-[#2B2B29] dark:hover:border-[#F5F1E8]'
                  }`}
                >
                  {peerProg !== undefined && (
                    <svg
                      className="pointer-events-none absolute -inset-2 w-[calc(100%+16px)] h-[calc(100%+16px)]"
                      viewBox="0 0 68 68"
                    >
                      <circle
                        cx="34"
                        cy="34"
                        r="30"
                        fill="none"
                        stroke={isDark ? '#F5F1E8' : '#0B0B0A'}
                        strokeOpacity="0.18"
                        strokeWidth="2.5"
                      />
                      <circle
                        cx="34"
                        cy="34"
                        r="30"
                        fill="none"
                        stroke={isDark ? '#4ADE80' : '#15803D'}
                        strokeWidth="2.5"
                        strokeLinecap="round"
                        strokeDasharray={circumference}
                        strokeDashoffset={dashOffset}
                        transform="rotate(-90 34 34)"
                      />
                    </svg>
                  )}
                  <PlatformIcon platform={peer.platform} className="w-4 h-4" />
                  <span className="text-[11px] font-medium max-w-[84px] truncate">{peer.name}</span>
                </motion.button>
              );
            })}
          </div>

          {/* Target Selection Strip (Multi-Select Peers + Local HTTP Vault + Watch Folder) */}
          <div className="space-y-3">
            <div className="flex items-center justify-between text-xs text-[#6B675E] dark:text-[#9A958B]">
              <span>Destination targets (click multiple peers to broadcast)</span>
              <span className="font-mono-tabular">
                {networkInfo?.lanUrls?.[0] ? networkInfo.lanUrls[0] : 'HTTP Ready'}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => onToggleTarget('http-vault')}
                className={`flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                  isHttpVaultTarget
                    ? 'bg-[#0B0B0A] text-[#F7F4ED] border-[#0B0B0A] dark:bg-[#F5F1E8] dark:text-[#000000] dark:border-[#F5F1E8]'
                    : 'bg-[#F7F4ED] text-[#111110] border-[#E2DDD2] hover:border-[#BDB5A6] dark:bg-[#121212] dark:text-[#F5F1E8] dark:border-[#1F1F1E]'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <Link2 className="w-4 h-4 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold truncate">Local HTTP URL &amp; QR</div>
                    <div
                      className={`text-[11px] truncate ${
                        isHttpVaultTarget
                          ? 'text-[#D6D0C4] dark:text-[#47453F]'
                          : 'text-[#6B675E] dark:text-[#9A958B]'
                      }`}
                    >
                      Any browser · No install
                    </div>
                  </div>
                </div>
                {isHttpVaultTarget && <Check className="w-4 h-4 shrink-0" />}
              </button>

              {remotePeers.slice(0, 3).map((peer) => {
                const selected = selectedTargetIds.includes(peer.id);
                return (
                  <button
                    key={peer.id}
                    type="button"
                    onClick={() =>
                      peer.isPaired ? onToggleTarget(peer.id) : onPeerTap(peer)
                    }
                    className={`flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                      selected
                        ? 'bg-[#0B0B0A] text-[#F7F4ED] border-[#0B0B0A] dark:bg-[#F5F1E8] dark:text-[#000000] dark:border-[#F5F1E8]'
                        : 'bg-[#F7F4ED] text-[#111110] border-[#E2DDD2] hover:border-[#BDB5A6] dark:bg-[#121212] dark:text-[#F5F1E8] dark:border-[#1F1F1E]'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <PlatformIcon platform={peer.platform} className="w-4 h-4 shrink-0" />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold truncate">{peer.name}</div>
                        <div
                          className={`text-[11px] truncate ${
                            selected
                              ? 'text-[#D6D0C4] dark:text-[#47453F]'
                              : 'text-[#6B675E] dark:text-[#9A958B]'
                          }`}
                        >
                          {peer.isPaired ? 'Paired · ' : ''}
                          {peer.platform} · {TRANSPORT_SPECS[peer.transport]?.shortLabel || 'LAN'}
                        </div>
                      </div>
                    </div>
                    {selected && <Check className="w-4 h-4 shrink-0" />}
                  </button>
                );
              })}

              {remotePeers.length === 0 && (
                <button
                  type="button"
                  onClick={onOpenPairModal}
                  className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl border border-dashed border-[#D5CFC2] dark:border-[#2B2B29] text-left hover:bg-[#EFEAE0] dark:hover:bg-[#121212] transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <HardDrive className="w-4 h-4 shrink-0 text-[#6B675E] dark:text-[#9A958B]" />
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-[#111110] dark:text-[#F5F1E8] truncate">
                        Pair Sender / Receiver
                      </div>
                      <div className="text-[11px] text-[#6B675E] dark:text-[#9A958B] truncate">
                        Code {formattedPairCode} or QR scan
                      </div>
                    </div>
                  </div>
                </button>
              )}
            </div>

            {/* Live Watch Folder Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#E2DDD2] dark:border-[#1F1F1E]">
              <button
                type="button"
                onClick={handleToggleWatchFolder}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                  watchFolderName
                    ? 'bg-[#0B0B0A] text-[#F7F4ED] border-[#0B0B0A] dark:bg-[#F5F1E8] dark:text-[#000000] dark:border-[#F5F1E8]'
                    : 'border-[#D5CFC2] dark:border-[#262624] text-[#111110] dark:text-[#F5F1E8] hover:bg-[#EFEAE0] dark:hover:bg-[#141414]'
                }`}
              >
                <FolderSync className="w-3.5 h-3.5" />
                <span>{watchFolderName ? `Watching: ${watchFolderName} (Stop)` : 'Watch Folder Auto-Beam'}</span>
              </button>
              {watchStatus && (
                <span className="text-[11px] text-[#6B675E] dark:text-[#9A958B] truncate max-w-[260px]">
                  {watchStatus}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Right Column: Large-File Drop Zone, Voice Note, E2EE & Transfer Controls */}
        <div className="lg:col-span-6 flex flex-col justify-between p-6 rounded-2xl border border-[#E2DDD2] dark:border-[#1F1F1E] bg-[#FAF8F3] dark:bg-[#0A0A0A] space-y-5">
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-semibold text-[#111110] dark:text-[#F5F1E8]">
                  Drop &amp; Stream Queue
                </h2>
                <p className="text-xs text-[#6B675E] dark:text-[#9A958B] mt-0.5">
                  Target: {targetLabel}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onPointerDown={startVoiceRecording}
                  onPointerUp={stopVoiceRecording}
                  onPointerLeave={() => {
                    if (isRecording) stopVoiceRecording();
                  }}
                  onClick={() => {
                    if (isRecording) stopVoiceRecording();
                  }}
                  title="Hold to record a voice memo (or tap Stop)"
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer select-none ${
                    isRecording
                      ? 'bg-[#B91C1C] text-white border-[#B91C1C]'
                      : 'border-[#D5CFC2] dark:border-[#262624] text-[#111110] dark:text-[#F5F1E8] hover:bg-[#EFEAE0] dark:hover:bg-[#141414]'
                  }`}
                >
                  {isRecording ? <Square className="w-3 h-3" /> : <Mic className="w-3.5 h-3.5" />}
                  <span className="font-mono-tabular">
                    {isRecording ? `Recording 0:${String(recordSeconds).padStart(2, '0')}` : 'Hold Voice'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#D5CFC2] dark:border-[#262624] text-[#111110] dark:text-[#F5F1E8] hover:bg-[#EFEAE0] dark:hover:bg-[#141414] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Files</span>
                </button>
                <button
                  type="button"
                  onClick={() => folderInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#D5CFC2] dark:border-[#262624] text-[#111110] dark:text-[#F5F1E8] hover:bg-[#EFEAE0] dark:hover:bg-[#141414] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <FolderUp className="w-3.5 h-3.5" />
                  <span>Folder</span>
                </button>
              </div>
            </div>

            {voiceError && <p className="text-xs text-[#B91C1C] dark:text-[#F87171]">{voiceError}</p>}
            {pasteToast && <p className="text-xs text-[#15803D] dark:text-[#4ADE80]">{pasteToast}</p>}

            <input
              ref={fileInputRef}
              type="file"
              multiple
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.length) onAddFiles(e.target.files);
                e.target.value = '';
              }}
            />
            <input
              ref={folderInputRef}
              type="file"
              multiple
              {...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.length) onAddFiles(e.target.files);
                e.target.value = '';
              }}
            />

            {/* Drag and Drop Area */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                if (e.dataTransfer.files?.length) {
                  onAddFiles(e.dataTransfer.files);
                }
              }}
              onClick={() => {
                if (queuedFiles.length === 0) fileInputRef.current?.click();
              }}
              className={`rounded-2xl border border-dashed transition-all duration-150 p-5 min-h-[185px] flex flex-col justify-center ${
                isDragging
                  ? 'border-[#0B0B0A] bg-[#EFEAE0] dark:border-[#F5F1E8] dark:bg-[#141414]'
                  : 'border-[#D5CFC2] bg-[#F7F4ED] dark:border-[#262624] dark:bg-[#000000]'
              } ${queuedFiles.length === 0 ? 'cursor-pointer hover:border-[#111110] dark:hover:border-[#F5F1E8]' : ''}`}
            >
              {queuedFiles.length === 0 ? (
                <div className="flex flex-col items-center text-center py-5 space-y-2">
                  <div className="w-11 h-11 rounded-xl border border-[#E2DDD2] dark:border-[#1F1F1E] bg-[#FAF8F3] dark:bg-[#0A0A0A] flex items-center justify-center text-[#111110] dark:text-[#F5F1E8]">
                    <Upload className="w-5 h-5" />
                  </div>
                  <p className="text-sm font-medium text-[#111110] dark:text-[#F5F1E8]">
                    Drop files, folders, or press Ctrl/Cmd+V to paste screenshots
                  </p>
                  <p className="text-xs text-[#6B675E] dark:text-[#9A958B]">
                    Chunked in {formatBytes(activeSpec.chunkBytes)} slices · Resumable · SHA-256 verified
                  </p>
                </div>
              ) : (
                <div className="space-y-2 max-h-[200px] overflow-y-auto pr-1">
                  <div className="flex items-center justify-between text-xs text-[#6B675E] dark:text-[#9A958B] pb-1">
                    <span className="font-mono-tabular">
                      {queuedFiles.length} {queuedFiles.length === 1 ? 'file' : 'files'} · {formatBytes(totalQueuedBytes)}
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onClearQueue();
                      }}
                      className="text-xs hover:text-[#111110] dark:hover:text-[#F5F1E8] underline cursor-pointer"
                    >
                      Clear all
                    </button>
                  </div>
                  {queuedFiles.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-3 px-3 py-2 rounded-xl border border-[#E2DDD2] dark:border-[#1F1F1E] bg-[#FAF8F3] dark:bg-[#0A0A0A]"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <FileIcon className="w-4 h-4 shrink-0 text-[#6B675E] dark:text-[#9A958B]" />
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-[#111110] dark:text-[#F5F1E8] truncate">
                            {item.name}
                          </div>
                          <div className="text-[11px] font-mono-tabular text-[#6B675E] dark:text-[#9A958B]">
                            {formatBytes(item.size)}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onRemoveQueuedFile(item.id)}
                        aria-label={`Remove ${item.name}`}
                        className="p-1.5 rounded-lg text-[#6B675E] dark:text-[#9A958B] hover:text-[#111110] dark:hover:text-[#F5F1E8] hover:bg-[#EFEAE0] dark:hover:bg-[#1A1A18] transition-colors cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Security, E2EE, ZIP Bundle & Link Controls */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-[#6B675E] dark:text-[#9A958B] mb-1">
                  Optional PIN
                </label>
                <div className="relative">
                  <Lock className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[#6B675E] dark:text-[#9A958B]" />
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={8}
                    placeholder="None"
                    value={pin}
                    onChange={(e) => setPin(e.target.value)}
                    className="w-full pl-8 pr-3 py-2 text-xs rounded-xl border border-[#E2DDD2] dark:border-[#1F1F1E] bg-[#F7F4ED] dark:bg-[#000000] text-[#111110] dark:text-[#F5F1E8] placeholder:text-[#9C968A] focus:outline-none focus:border-[#0B0B0A] dark:focus:border-[#F5F1E8] font-mono-tabular"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-[#6B675E] dark:text-[#9A958B] mb-1">
                  Burn after downloads
                </label>
                <select
                  value={maxDownloads}
                  onChange={(e) => setMaxDownloads(Number(e.target.value))}
                  className="w-full px-3 py-2 text-xs rounded-xl border border-[#E2DDD2] dark:border-[#1F1F1E] bg-[#F7F4ED] dark:bg-[#000000] text-[#111110] dark:text-[#F5F1E8] focus:outline-none focus:border-[#0B0B0A] dark:focus:border-[#F5F1E8]"
                >
                  <option value={1}>1 download (Burn)</option>
                  <option value={5}>5 downloads</option>
                  <option value={10}>10 downloads</option>
                  <option value={50}>50 downloads</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-[#6B675E] dark:text-[#9A958B] mb-1">
                  Link lifetime
                </label>
                <select
                  value={expiresInMinutes}
                  onChange={(e) => setExpiresInMinutes(Number(e.target.value))}
                  className="w-full px-3 py-2 text-xs rounded-xl border border-[#E2DDD2] dark:border-[#1F1F1E] bg-[#F7F4ED] dark:bg-[#000000] text-[#111110] dark:text-[#F5F1E8] focus:outline-none focus:border-[#0B0B0A] dark:focus:border-[#F5F1E8]"
                >
                  <option value={15}>15 minutes</option>
                  <option value={60}>1 hour</option>
                  <option value={360}>6 hours</option>
                  <option value={1440}>24 hours</option>
                </select>
              </div>
            </div>

            {/* Client-Side E2EE & Streaming .zip Toggles */}
            <div className="flex flex-col gap-2.5 pt-1">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setEncrypt((prev) => {
                      const next = !prev;
                      if (next) setBundleAsZip(false);
                      return next;
                    });
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                    encrypt
                      ? 'bg-[#0B0B0A] text-[#F7F4ED] border-[#0B0B0A] dark:bg-[#F5F1E8] dark:text-[#000000] dark:border-[#F5F1E8]'
                      : 'border-[#D5CFC2] dark:border-[#262624] text-[#111110] dark:text-[#F5F1E8] hover:bg-[#EFEAE0] dark:hover:bg-[#141414]'
                  }`}
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>{encrypt ? 'AES-256-GCM E2EE Active' : 'Encrypt Client-Side (E2EE)'}</span>
                </button>

                {queuedFiles.length > 1 && (
                  <button
                    type="button"
                    disabled={encrypt}
                    onClick={() => setBundleAsZip((prev) => !prev)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer disabled:opacity-45 ${
                      bundleAsZip
                        ? 'bg-[#0B0B0A] text-[#F7F4ED] border-[#0B0B0A] dark:bg-[#F5F1E8] dark:text-[#000000] dark:border-[#F5F1E8]'
                        : 'border-[#D5CFC2] dark:border-[#262624] text-[#111110] dark:text-[#F5F1E8] hover:bg-[#EFEAE0] dark:hover:bg-[#141414]'
                    }`}
                  >
                    <Archive className="w-3.5 h-3.5" />
                    <span>Bundle as single streaming .zip</span>
                  </button>
                )}
              </div>

              {encrypt && (
                <input
                  type="text"
                  value={passphrase}
                  onChange={(e) => setPassphrase(e.target.value)}
                  placeholder={`Shared passphrase (defaults to pairing key ${localDevice.pairCode})`}
                  className="w-full px-3 py-2 text-xs font-mono-tabular rounded-xl border border-[#E2DDD2] dark:border-[#1F1F1E] bg-[#F7F4ED] dark:bg-[#000000] text-[#111110] dark:text-[#F5F1E8] placeholder:text-[#9C968A]"
                />
              )}
            </div>
          </div>

          {/* Primary Action CTA: Pitch Black in Light Mode, Warm Ivory in Pure Black Mode */}
          <motion.button
            type="button"
            whileTap={{ scale: 0.985 }}
            disabled={queuedFiles.length === 0}
            onClick={() =>
              onStartTransfer({
                pin,
                maxDownloads,
                expiresInMinutes,
                encrypt,
                passphrase: passphrase.trim() || localDevice.pairCode,
                bundleAsZip: bundleAsZip && !encrypt && queuedFiles.length > 1,
              })
            }
            className="w-full inline-flex items-center justify-center gap-2.5 px-5 py-3.5 rounded-xl text-sm font-semibold transition-all duration-150 bg-[#0B0B0A] text-[#F7F4ED] hover:bg-[#232320] dark:bg-[#F5F1E8] dark:text-[#000000] dark:hover:bg-[#E7E0D0] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
          >
            <Send className="w-4 h-4" />
            <span>
              {queuedFiles.length === 0
                ? 'Select files, paste screenshot, or hold Voice'
                : !isHttpVaultTarget && selectedPeers.length > 1
                ? `Broadcast ${queuedFiles.length} ${queuedFiles.length === 1 ? 'file' : 'files'} to ${selectedPeers.length} peers`
                : !isHttpVaultTarget && selectedPeers.length === 1
                ? `Push ${queuedFiles.length} ${queuedFiles.length === 1 ? 'file' : 'files'} to ${selectedPeers[0].name}`
                : bundleAsZip && queuedFiles.length > 1 && !encrypt
                ? `Stream ${queuedFiles.length} files as .zip HTTP URL`
                : `Stream ${queuedFiles.length} ${queuedFiles.length === 1 ? 'file' : 'files'} to HTTP URL`}
            </span>
          </motion.button>
        </div>
      </section>

      {/* Active & Completed Transfers Stream */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-display text-lg font-semibold text-[#111110] dark:text-[#F5F1E8]">
              Transfer Activity
            </h2>
            <p className="text-xs text-[#6B675E] dark:text-[#9A958B]">
              Real-time chunk progress, speed telemetry, in-browser media preview, and HTTP download actions
            </p>
          </div>
          <span className="font-mono-tabular text-xs text-[#6B675E] dark:text-[#9A958B]">
            {transfers.length} {transfers.length === 1 ? 'session' : 'sessions'}
          </span>
        </div>

        {transfers.length === 0 ? (
          <div className="p-8 rounded-2xl border border-[#E2DDD2] dark:border-[#1F1F1E] bg-[#FAF8F3] dark:bg-[#0A0A0A] text-center">
            <p className="text-sm font-medium text-[#111110] dark:text-[#F5F1E8]">
              No active transfers yet
            </p>
            <p className="text-xs text-[#6B675E] dark:text-[#9A958B] mt-1">
              Drop files, press Ctrl/Cmd+V to paste a screenshot, or hold Voice above to stream.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            <AnimatePresence initial={false}>
              {transfers.map((tr) => {
                const fullUrl = tr.downloadUrl ? `${window.location.origin}${tr.downloadUrl}` : '';
                return (
                  <motion.div
                    key={tr.id}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                    className="p-4 rounded-2xl border border-[#E2DDD2] dark:border-[#1F1F1E] bg-[#FAF8F3] dark:bg-[#0A0A0A] space-y-3"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-[#111110] dark:text-[#F5F1E8] truncate">
                            {tr.fileName}
                          </span>
                          <span className="text-xs text-[#6B675E] dark:text-[#9A958B] whitespace-nowrap">
                            · {tr.direction === 'send' ? `To ${tr.peerName}` : `From ${tr.peerName}`}
                          </span>
                          {tr.encrypted && (
                            <span className="inline-flex items-center gap-1 text-xs text-[#15803D] dark:text-[#4ADE80]">
                              · <ShieldCheck className="w-3 h-3" /> E2EE
                            </span>
                          )}
                          {tr.isBundle && (
                            <span className="text-xs text-[#6B675E] dark:text-[#9A958B]">
                              · Streaming .zip ({tr.bundleFileCount} files)
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2 text-xs text-[#6B675E] dark:text-[#9A958B] font-mono-tabular">
                          <span>
                            {formatBytes(tr.bytesTransferred)} / {formatBytes(tr.fileSize)}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{TRANSPORT_SPECS[tr.mode].shortLabel}</span>
                          {tr.status === 'uploading' && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{tr.speedMbps.toFixed(1)} MB/s</span>
                              <span aria-hidden="true">·</span>
                              <span>ETA {formatDuration(tr.etaSeconds)}</span>
                            </>
                          )}
                          {tr.status === 'awaiting-accept' && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-[#B45309] dark:text-[#FBBF24]">
                                Waiting for peer acceptance
                              </span>
                            </>
                          )}
                          {tr.status === 'paused' && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-[#B45309] dark:text-[#FBBF24]">Paused</span>
                            </>
                          )}
                          {tr.status === 'completed' && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-[#15803D] dark:text-[#4ADE80]">
                                Verified &amp; Ready
                              </span>
                            </>
                          )}
                          {(tr.status === 'declined' || tr.status === 'error' || tr.status === 'cancelled') && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-[#B91C1C] dark:text-[#F87171]">
                                {tr.errorMessage || tr.status}
                              </span>
                            </>
                          )}
                        </div>
                      </div>

                      {/* Controls */}
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {tr.status === 'uploading' && (
                          <button
                            type="button"
                            onClick={() => onPauseTransfer(tr.id)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#D5CFC2] dark:border-[#262624] text-[#111110] dark:text-[#F5F1E8] hover:bg-[#EFEAE0] dark:hover:bg-[#141414] cursor-pointer"
                          >
                            <Pause className="w-3.5 h-3.5" />
                            <span>Pause</span>
                          </button>
                        )}
                        {tr.status === 'paused' && (
                          <button
                            type="button"
                            onClick={() => onResumeTransfer(tr.id)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-[#0B0B0A] text-[#F7F4ED] dark:bg-[#F5F1E8] dark:text-[#000000] cursor-pointer"
                          >
                            <Play className="w-3.5 h-3.5" />
                            <span>Resume</span>
                          </button>
                        )}
                        {(tr.status === 'uploading' || tr.status === 'paused' || tr.status === 'awaiting-accept') && (
                          <button
                            type="button"
                            onClick={() => onCancelTransfer(tr.id)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#D5CFC2] dark:border-[#262624] text-[#6B675E] dark:text-[#9A958B] hover:text-[#B91C1C] dark:hover:text-[#F87171] cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                            <span>Cancel</span>
                          </button>
                        )}
                        {tr.status === 'completed' && fullUrl && (
                          <>
                            {!tr.isBundle && (
                              <button
                                type="button"
                                onClick={() =>
                                  onPreview({
                                    fileName: tr.fileName,
                                    fileSize: tr.fileSize,
                                    mimeType: tr.mimeType || 'application/octet-stream',
                                    downloadUrl: tr.downloadUrl!,
                                    encrypted: tr.encrypted,
                                    kdfSalt: tr.kdfSalt,
                                  })
                                }
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#D5CFC2] dark:border-[#262624] text-[#111110] dark:text-[#F5F1E8] hover:bg-[#EFEAE0] dark:hover:bg-[#141414] cursor-pointer"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                <span>{tr.encrypted ? 'Decrypt' : 'Preview'}</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleCopy(fullUrl, tr.id)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#D5CFC2] dark:border-[#262624] text-[#111110] dark:text-[#F5F1E8] hover:bg-[#EFEAE0] dark:hover:bg-[#141414] cursor-pointer"
                            >
                              {copiedId === tr.id ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                              <span>{copiedId === tr.id ? 'Copied' : 'Copy URL'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setQrTransferId((prev) => (prev === tr.id ? null : tr.id))}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#D5CFC2] dark:border-[#262624] text-[#111110] dark:text-[#F5F1E8] hover:bg-[#EFEAE0] dark:hover:bg-[#141414] cursor-pointer"
                            >
                              <QrCode className="w-3.5 h-3.5" />
                              <span>QR</span>
                            </button>
                            <a
                              href={tr.downloadUrl}
                              download={tr.fileName}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#0B0B0A] text-[#F7F4ED] dark:bg-[#F5F1E8] dark:text-[#000000] hover:opacity-90 transition-opacity"
                            >
                              <Download className="w-3.5 h-3.5" />
                              <span>Download</span>
                            </a>
                          </>
                        )}
                        {(tr.status === 'declined' || tr.status === 'cancelled' || tr.status === 'error') && (
                          <button
                            type="button"
                            onClick={() => onCancelTransfer(tr.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-lg text-[#6B675E] dark:text-[#9A958B] hover:text-[#111110] dark:hover:text-[#F5F1E8] cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Dismiss</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Progress Bar */}
                    <div className="h-1.5 w-full rounded-full bg-[#EFEAE0] dark:bg-[#161615] overflow-hidden">
                      <div
                        className="h-full bg-[#0B0B0A] dark:bg-[#F5F1E8] transition-all duration-150"
                        style={{ width: `${Math.min(100, Math.max(0, tr.progress))}%` }}
                      />
                    </div>

                    {/* Inline QR / LAN URL Drawer */}
                    {activeQrTransfer && activeQrTransfer.id === tr.id && activeQrTransfer.downloadUrl && (
                      <div className="pt-3 mt-1 border-t border-[#E2DDD2] dark:border-[#1F1F1E] flex flex-col sm:flex-row items-start sm:items-center gap-4">
                        <QrCodeSvg value={fullUrl} isDark={isDark} size={128} />
                        <div className="space-y-2 min-w-0 flex-1">
                          <div className="text-xs font-semibold text-[#111110] dark:text-[#F5F1E8]">
                            Scan or open HTTP URL on any device
                          </div>
                          <div className="p-2.5 rounded-xl border border-[#E2DDD2] dark:border-[#1F1F1E] bg-[#F7F4ED] dark:bg-[#000000] font-mono-tabular text-xs text-[#111110] dark:text-[#F5F1E8] break-all">
                            {fullUrl}
                          </div>
                          {networkInfo?.lanUrls?.[0] && (
                            <div className="text-[11px] font-mono-tabular text-[#6B675E] dark:text-[#9A958B] break-all">
                              Direct LAN URL: {networkInfo.lanUrls[0]}
                              {tr.downloadUrl}
                            </div>
                          )}
                          {tr.sha256 && (
                            <div className="text-[11px] font-mono-tabular text-[#6B675E] dark:text-[#9A958B] truncate">
                              SHA-256: {tr.sha256}
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </motion.div>
                );
              })}
            </AnimatePresence>
          </div>
        )}
      </section>
    </div>
  );
}

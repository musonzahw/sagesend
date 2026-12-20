import { useCallback, useEffect, useRef, useState } from 'react';
import { Moon, Sun, Wifi, X } from 'lucide-react';
import {
  ActiveTransfer,
  ClipboardItem,
  CustomHotspotConfig,
  HotspotPingNotice,
  IncomingOffer,
  IncomingPairRequest,
  NavSection,
  NetworkInfo,
  PairingMode,
  PeerDevice,
  PlatformKind,
  QueuedFile,
  ShareLinkRecord,
  TransferHistoryEntry,
  TransportMode,
  VisibilityMode,
} from './types/transfer';
import {
  detectPlatform,
  formatBytes,
  generateRandomPairKey,
  generateSasCode,
  getInitialDeviceName,
  TRANSPORT_SPECS,
} from './utils/format';
import { deriveAesGcmKey, encryptChunkFrame, generateSaltBase64 } from './utils/crypto';
import { playChime } from './utils/chime';
import { RadarWorkspace, TransferStartOptions } from './components/RadarWorkspace';
import { HttpLinksView } from './components/HttpLinksView';
import { ClipboardBeamView } from './components/ClipboardBeamView';
import { HistoryView } from './components/HistoryView';
import { StackBlueprintView } from './components/StackBlueprintView';
import { IncomingOfferModal } from './components/IncomingOfferModal';
import { PairDeviceModal } from './components/PairDeviceModal';
import { IncomingPairModal } from './components/IncomingPairModal';
import { MediaPreviewModal, PreviewTarget } from './components/MediaPreviewModal';
import { CustomHotspotModal } from './components/CustomHotspotModal';

interface PendingOutgoingBatch {
  offerId: string;
  targetPeerId: string;
  targetPeerName: string;
  mode: TransportMode;
  files: QueuedFile[];
  transferIds: string[];
  options: TransferStartOptions;
}

interface TransferController {
  paused: boolean;
  cancelled: boolean;
  resumeResolver?: () => void;
}

interface IncomingTransferReady {
  fromPeerName: string;
  fileName: string;
  fileSize: number;
  downloadPath: string;
  hasPin: boolean;
  encrypted: boolean;
  saveStatus?: string;
}

const HISTORY_STORAGE_KEY = 'sagesend_history_v1';
const HOTSPOT_STORAGE_KEY = 'sagesend_custom_hotspot_v1';

function loadSavedHotspot(): CustomHotspotConfig {
  const fallback: CustomHotspotConfig = {
    ssid: '',
    password: '',
    security: 'WPA',
    hidden: false,
    band: '5GHz',
    hostIp: '',
  };
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(HOTSPOT_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<CustomHotspotConfig>;
    const hostIp = parsed.hostIp || fallback.hostIp;
    return {
      ...fallback,
      ...parsed,
      ssid: parsed.ssid || fallback.ssid,
      hostIp,
    };
  } catch {
    return fallback;
  }
}

export default function App() {
  const [isDark, setIsDark] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.localStorage.getItem('sagesend_theme') === 'dark';
  });

  const [chimeEnabled, setChimeEnabled] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    return window.localStorage.getItem('sagesend_chime') !== 'off';
  });

  const [activeNav, setActiveNav] = useState<NavSection>('transfer');

  const [localDevice, setLocalDevice] = useState<{
    id: string;
    name: string;
    platform: PlatformKind;
    transport: TransportMode;
    visibility: VisibilityMode;
    pairCode: string;
  }>(() => {
    const platform = detectPlatform();
    const id =
      typeof window !== 'undefined'
        ? window.sessionStorage.getItem('sagesend_peer_id') || crypto.randomUUID()
        : 'local-peer';
    const pairCode = generateRandomPairKey();
    if (typeof window !== 'undefined') {
      window.sessionStorage.setItem('sagesend_peer_id', id);
    }
    return {
      id,
      name: getInitialDeviceName(platform),
      platform,
      transport: 'lan-wifi',
      visibility: 'everyone',
      pairCode,
    };
  });

  const [peers, setPeers] = useState<PeerDevice[]>([]);
  const [selectedTargetIds, setSelectedTargetIds] = useState<string[]>(['http-vault']);
  const [queuedFiles, setQueuedFiles] = useState<QueuedFile[]>([]);
  const [transfers, setTransfers] = useState<ActiveTransfer[]>([]);
  const [historyEntries, setHistoryEntries] = useState<TransferHistoryEntry[]>(() => {
    if (typeof window === 'undefined') return [];
    try {
      const raw = window.localStorage.getItem(HISTORY_STORAGE_KEY);
      return raw ? (JSON.parse(raw) as TransferHistoryEntry[]) : [];
    } catch {
      return [];
    }
  });
  const [incomingOffer, setIncomingOffer] = useState<IncomingOffer | null>(null);
  const [incomingTransferReady, setIncomingTransferReady] =
    useState<IncomingTransferReady | null>(null);
  const [incomingPairRequest, setIncomingPairRequest] = useState<IncomingPairRequest | null>(null);
  const [pairModalOpen, setPairModalOpen] = useState(false);
  const [hotspotModalOpen, setHotspotModalOpen] = useState(false);
  const [customHotspot, setCustomHotspot] = useState<CustomHotspotConfig>(loadSavedHotspot);
  const [sharedHotspots, setSharedHotspots] = useState<CustomHotspotConfig[]>([]);
  const [hotspotPingNotice, setHotspotPingNotice] = useState<HotspotPingNotice | null>(null);
  const [previewTarget, setPreviewTarget] = useState<PreviewTarget | null>(null);
  const [pairFeedback, setPairFeedback] = useState<{
    tone: 'neutral' | 'success' | 'error';
    text: string;
  } | null>(null);
  const [shareLinks, setShareLinks] = useState<ShareLinkRecord[]>([]);
  const [clipboardItems, setClipboardItems] = useState<ClipboardItem[]>([]);
  const [networkInfo, setNetworkInfo] = useState<NetworkInfo | null>(null);
  const [wsConnected, setWsConnected] = useState(false);
  const [rttMs, setRttMs] = useState<number | null>(null);

  const pendingAutoPairRef = useRef<string | null>(
    typeof window !== 'undefined'
      ? new URLSearchParams(window.location.search).get('pair')?.replace(/\D/g, '').slice(0, 6) || null
      : null
  );

  const wsRef = useRef<WebSocket | null>(null);
  const localDeviceRef = useRef(localDevice);
  localDeviceRef.current = localDevice;
  const chimeRef = useRef(chimeEnabled);
  chimeRef.current = chimeEnabled;
  const customHotspotRef = useRef(customHotspot);
  customHotspotRef.current = customHotspot;
  const lastDetectedHotspotIpRef = useRef<string | null>(null);

  const outgoingBatchesRef = useRef<Map<string, PendingOutgoingBatch>>(new Map());
  const controllersRef = useRef<Map<string, TransferController>>(new Map());

  // Sync theme & chime preferences
  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
    window.localStorage.setItem('sagesend_theme', isDark ? 'dark' : 'light');
  }, [isDark]);

  useEffect(() => {
    window.localStorage.setItem('sagesend_chime', chimeEnabled ? 'on' : 'off');
  }, [chimeEnabled]);

  const recordHistory = useCallback((entry: TransferHistoryEntry) => {
    setHistoryEntries((prev) => {
      if (prev.some((e) => e.id === entry.id)) return prev;
      const next = [entry, ...prev].slice(0, 100);
      try {
        window.localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore quota errors
      }
      return next;
    });
  }, []);

  const fetchNetworkInfo = useCallback(async () => {
    try {
      const res = await fetch('/api/network-info');
      if (res.ok) {
        const data = await res.json();
        setNetworkInfo(data);
      }
    } catch {
      // Ignore transient network errors
    }
  }, []);

  const fetchLinks = useCallback(async () => {
    try {
      const res = await fetch('/api/links');
      if (res.ok) {
        const data = await res.json();
        setShareLinks(data.links || []);
      }
    } catch {
      // Ignore
    }
  }, []);

  const fetchHotspots = useCallback(async () => {
    try {
      const res = await fetch('/api/hotspot');
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.hotspots)) {
          setSharedHotspots(data.hotspots);
        }
      }
    } catch {
      // Ignore
    }
  }, []);

  useEffect(() => {
    fetchNetworkInfo();
    fetchLinks();
    fetchHotspots();
  }, [fetchHotspots, fetchLinks, fetchNetworkInfo]);

  // Detect system-settings hotspot activation when returning from Phone Settings or on network change
  useEffect(() => {
    const emitPing = async (payload: Record<string, unknown>) => {
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'hotspot:ping', ...payload }));
        return;
      }
      try {
        await fetch('/api/hotspot/ping', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
      } catch {
        // Ignore transient network errors
      }
    };

    const probeHotspotSubnet = async () => {
      try {
        const res = await fetch('/api/network-info');
        if (!res.ok) return;
        const data = (await res.json()) as NetworkInfo;
        setNetworkInfo(data);
        const ips = Array.isArray(data.lanIps) ? data.lanIps : [];

        let detectedHostIp: string | null = null;
        for (const ip of ips) {
          if (ip === '192.168.43.1') {
            detectedHostIp = `${ip}:${data.port}`;
            break;
          }
          if (ip === '172.20.10.1') {
            detectedHostIp = `${ip}:${data.port}`;
            break;
          }
          if (ip === '192.168.137.1') {
            detectedHostIp = `${ip}:${data.port}`;
            break;
          }
        }

        if (detectedHostIp && detectedHostIp !== lastDetectedHotspotIpRef.current) {
          lastDetectedHotspotIpRef.current = detectedHostIp;
          await emitPing({
            active: true,
            ssid: customHotspotRef.current.ssid,
            hostIp: detectedHostIp,
            ownerPeerId: localDeviceRef.current.id,
            ownerName: localDeviceRef.current.name,
            pairCode: localDeviceRef.current.pairCode,
            source: 'system-settings',
          });
        } else if (!detectedHostIp && lastDetectedHotspotIpRef.current) {
          lastDetectedHotspotIpRef.current = null;
          await emitPing({
            active: false,
            ssid: customHotspotRef.current.ssid,
            ownerPeerId: localDeviceRef.current.id,
            ownerName: localDeviceRef.current.name,
            source: 'system-settings',
          });
        }
      } catch {
        // Ignore probe failures
      }
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void probeHotspotSubnet();
      }
    };

    const handleOnline = () => {
      void probeHotspotSubnet();
    };

    const navConnection = (
      navigator as Navigator & {
        connection?: EventTarget;
      }
    ).connection;

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('online', handleOnline);
    navConnection?.addEventListener('change', handleOnline);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('online', handleOnline);
      navConnection?.removeEventListener('change', handleOnline);
    };
  }, []);

  // Execute chunked HTTP upload for a single file (with optional AES-256-GCM E2EE)
  const streamFileTransfer = useCallback(
    async (
      transferId: string,
      file: File,
      mode: TransportMode,
      targetPeerId: string | undefined,
      targetPeerName: string,
      options: TransferStartOptions
    ): Promise<string | null> => {
      const controller: TransferController = { paused: false, cancelled: false };
      controllersRef.current.set(transferId, controller);

      const chunkSize = TRANSPORT_SPECS[mode].chunkBytes;
      const totalChunks = Math.max(1, Math.ceil(file.size / chunkSize));

      try {
        const kdfSalt = options.encrypt ? generateSaltBase64() : undefined;
        const aesKey = options.encrypt
          ? await deriveAesGcmKey(options.passphrase || localDeviceRef.current.pairCode, kdfSalt!)
          : null;

        const initRes = await fetch('/api/transfers/init', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fileName: file.name,
            fileSize: file.size,
            mimeType: file.type || 'application/octet-stream',
            totalChunks,
            mode,
            senderPeerId: localDeviceRef.current.id,
            senderName: localDeviceRef.current.name,
            targetPeerId,
            pin: options.pin,
            maxDownloads: options.maxDownloads,
            expiresInMinutes: options.expiresInMinutes,
            encrypted: options.encrypt,
            encryptionAlg: options.encrypt ? 'AES-256-GCM' : undefined,
            kdfSalt,
          }),
        });

        if (!initRes.ok) {
          throw new Error('Failed to initialize transfer session');
        }

        const { fileId } = await initRes.json();
        let bytesUploaded = 0;
        const startTime = performance.now();

        setTransfers((prev) =>
          prev.map((t) => (t.id === transferId ? { ...t, status: 'uploading' } : t))
        );

        for (let idx = 0; idx < totalChunks; idx++) {
          if (controller.cancelled) {
            setTransfers((prev) =>
              prev.map((t) =>
                t.id === transferId ? { ...t, status: 'cancelled', errorMessage: 'Cancelled' } : t
              )
            );
            return null;
          }

          if (controller.paused) {
            setTransfers((prev) =>
              prev.map((t) => (t.id === transferId ? { ...t, status: 'paused' } : t))
            );
            await new Promise<void>((resolve) => {
              controller.resumeResolver = resolve;
            });
            if (controller.cancelled) {
              setTransfers((prev) =>
                prev.map((t) =>
                  t.id === transferId ? { ...t, status: 'cancelled', errorMessage: 'Cancelled' } : t
                )
              );
              return null;
            }
            setTransfers((prev) =>
              prev.map((t) => (t.id === transferId ? { ...t, status: 'uploading' } : t))
            );
          }

          const start = idx * chunkSize;
          const end = Math.min(file.size, start + chunkSize);
          const slice = file.slice(start, end);

          let payload: BodyInit = slice;
          if (aesKey) {
            const plainBuf = await slice.arrayBuffer();
            payload = await encryptChunkFrame(plainBuf, aesKey);
          }

          const chunkRes = await fetch(`/api/transfers/${fileId}/chunk/${idx}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/octet-stream' },
            body: payload,
          });

          if (!chunkRes.ok) {
            throw new Error(`Chunk ${idx + 1} failed`);
          }

          bytesUploaded += end - start;
          const elapsedSec = Math.max(0.05, (performance.now() - startTime) / 1000);
          const bytesPerSec = bytesUploaded / elapsedSec;
          const speedMbps = bytesPerSec / (1024 * 1024);
          const remainingBytes = Math.max(0, file.size - bytesUploaded);
          const etaSeconds = bytesPerSec > 0 ? remainingBytes / bytesPerSec : null;
          const progress = file.size > 0 ? (bytesUploaded / file.size) * 96 : 96;

          setTransfers((prev) =>
            prev.map((t) =>
              t.id === transferId
                ? {
                    ...t,
                    bytesTransferred: bytesUploaded,
                    progress,
                    speedMbps,
                    etaSeconds,
                  }
                : t
            )
          );

          if (targetPeerId && wsRef.current?.readyState === WebSocket.OPEN) {
            wsRef.current.send(
              JSON.stringify({
                type: 'transfer:progress',
                targetPeerId,
                transferId,
                fileName: file.name,
                fileSize: file.size,
                mimeType: file.type || 'application/octet-stream',
                bytesTransferred: bytesUploaded,
                progress,
                speedMbps,
                mode,
                encrypted: options.encrypt,
                senderName: localDeviceRef.current.name,
              })
            );
          }
        }

        setTransfers((prev) =>
          prev.map((t) =>
            t.id === transferId ? { ...t, status: 'assembling', progress: 98 } : t
          )
        );

        const completeRes = await fetch(`/api/transfers/${fileId}/complete`, {
          method: 'POST',
        });

        if (!completeRes.ok) {
          throw new Error('Failed to verify & assemble transfer');
        }

        const { link } = await completeRes.json();

        setTransfers((prev) =>
          prev.map((t) =>
            t.id === transferId
              ? {
                  ...t,
                  status: 'completed',
                  progress: 100,
                  bytesTransferred: file.size,
                  downloadUrl: link.downloadPath,
                  sha256: link.sha256Actual,
                  encrypted: link.encrypted,
                  encryptionAlg: link.encryptionAlg,
                  kdfSalt: link.kdfSalt,
                  etaSeconds: 0,
                }
              : t
          )
        );

        recordHistory({
          id: transferId,
          fileName: file.name,
          fileSize: file.size,
          mimeType: file.type || 'application/octet-stream',
          direction: 'send',
          peerName: targetPeerName,
          mode,
          sha256: link.sha256Actual,
          downloadUrl: link.downloadPath,
          encrypted: link.encrypted,
          kdfSalt: link.kdfSalt,
          completedAt: Date.now(),
        });

        playChime('complete', chimeRef.current);

        if (targetPeerId && wsRef.current?.readyState === WebSocket.OPEN) {
          wsRef.current.send(
            JSON.stringify({
              type: 'transfer:ready',
              targetPeerId,
              transferId,
              fileName: file.name,
              fileSize: file.size,
              mimeType: file.type || 'application/octet-stream',
              downloadUrl: link.downloadPath,
              sha256: link.sha256Actual,
              mode,
              encrypted: link.encrypted,
              encryptionAlg: link.encryptionAlg,
              kdfSalt: link.kdfSalt,
              senderName: localDeviceRef.current.name,
            })
          );
        }

        fetchLinks();
        return fileId as string;
      } catch (err) {
        setTransfers((prev) =>
          prev.map((t) =>
            t.id === transferId
              ? {
                  ...t,
                  status: 'error',
                  errorMessage: err instanceof Error ? err.message : 'Transfer failed',
                }
              : t
          )
        );
        return null;
      } finally {
        controllersRef.current.delete(transferId);
      }
    },
    [fetchLinks, recordHistory]
  );

  // WebSocket real-time discovery & signaling connection
  useEffect(() => {
    let closed = false;
    let reconnectTimer: number | undefined;
    let pingInterval: number | undefined;

    const connect = () => {
      const wsProto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const socket = new WebSocket(`${wsProto}//${window.location.host}/ws`);
      wsRef.current = socket;

      socket.onopen = () => {
        setWsConnected(true);
        const dev = localDeviceRef.current;
        socket.send(
          JSON.stringify({
            type: 'peer:register',
            ...dev,
          })
        );
        socket.send(JSON.stringify({ type: 'ping', ts: performance.now() }));
        pingInterval = window.setInterval(() => {
          if (socket.readyState === WebSocket.OPEN) {
            socket.send(JSON.stringify({ type: 'ping', ts: performance.now() }));
          }
        }, 8000);
      };

      socket.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);

          if (msg.type === 'pong' && typeof msg.ts === 'number') {
            setRttMs(Math.max(1, Math.round(performance.now() - msg.ts)));
            return;
          }

          if (msg.type === 'peer:registered') {
            const pendingCode = pendingAutoPairRef.current;
            if (pendingCode && pendingCode.length === 6 && pendingCode !== localDeviceRef.current.pairCode) {
              pendingAutoPairRef.current = null;
              socket.send(
                JSON.stringify({
                  type: 'pair:request',
                  targetPairCode: pendingCode,
                  autoPair: true,
                })
              );
              const url = new URL(window.location.href);
              url.searchParams.delete('pair');
              window.history.replaceState({}, '', url.toString());
            }
            return;
          }

          if (msg.type === 'peers:sync' && Array.isArray(msg.peers)) {
            setPeers(msg.peers);
            fetchNetworkInfo();
            return;
          }

          if (msg.type === 'hotspot:sync' && Array.isArray(msg.hotspots)) {
            setSharedHotspots(msg.hotspots);
            return;
          }

          if (msg.type === 'hotspot:ping') {
            if (msg.active) {
              playChime('pair', chimeRef.current);
              setHotspotPingNotice({
                active: true,
                ssid: String(msg.ssid || 'Phone Hotspot'),
                hostIp: String(msg.hostIp || '192.168.43.1:2001'),
                ownerPeerId: String(msg.ownerPeerId || 'system-hotspot'),
                ownerName: String(msg.ownerName || 'Phone Hotspot'),
                pairCode: msg.pairCode ? String(msg.pairCode) : undefined,
                interfaceName: msg.interfaceName ? String(msg.interfaceName) : undefined,
                source: msg.source === 'app' ? 'app' : 'system-settings',
                detectedAt: Number(msg.detectedAt || Date.now()),
              });
            } else {
              setHotspotPingNotice((prev) => {
                if (!prev) return null;
                if (
                  prev.ownerPeerId === String(msg.ownerPeerId || '') ||
                  prev.ssid === String(msg.ssid || '')
                ) {
                  return null;
                }
                return prev;
              });
            }
            fetchHotspots();
            return;
          }

          if (msg.type === 'pair:incoming') {
            playChime('pair', chimeRef.current);
            setIncomingPairRequest({
              requestId: msg.requestId,
              fromPeerId: msg.fromPeerId,
              fromName: msg.fromName,
              fromPlatform: msg.fromPlatform || 'Web',
              fromPairCode: msg.fromPairCode || '000000',
              pairingMode: (msg.pairingMode || 'qr-code') as PairingMode,
              linkKey: String(msg.linkKey || ''),
            });
            return;
          }

          if (msg.type === 'pair:pending') {
            setPairFeedback({
              tone: 'neutral',
              text: `Waiting for ${msg.targetName} to confirm. Shared key: ${msg.linkKey || '—'}.`,
            });
            return;
          }

          if (msg.type === 'pair:established') {
            playChime('pair', chimeRef.current);
            const noticeText = `Connected to ${msg.peerName}. Shared key: ${msg.linkKey || '—'}.`;
            setPairFeedback({
              tone: 'success',
              text: noticeText,
            });
            if (msg.peerId) {
              setSelectedTargetIds([msg.peerId]);
            }
            setActiveNav('transfer');
            setPairModalOpen(false);
            window.setTimeout(() => {
              setPairFeedback((current) =>
                current?.text === noticeText ? null : current
              );
            }, 8000);
            return;
          }

          if (msg.type === 'pair:error') {
            setPairFeedback({
              tone: 'error',
              text: msg.message || 'Pairing failed.',
            });
            return;
          }

          if (msg.type === 'transfer:offer') {
            playChime('offer', chimeRef.current);
            setIncomingOffer({
              offerId: msg.offerId,
              fromPeerId: msg.fromPeerId,
              fromPeerName: msg.fromPeerName,
              fromPlatform: msg.fromPlatform || 'Web',
              mode: msg.mode || 'lan-wifi',
              sasCode: msg.sasCode || '0000',
              encrypted: Boolean(msg.encrypted),
              files: msg.files || [],
              receivedAt: Date.now(),
            });
            return;
          }

          if (msg.type === 'transfer:stored') {
            const downloadPath = String(msg.downloadPath || '');
            const fileName = String(msg.fileName || 'Received file');
            const hasPin = Boolean(msg.hasPin);
            const encrypted = Boolean(msg.encrypted);
            setIncomingTransferReady({
              fromPeerName: String(msg.fromPeerName || 'Nearby device'),
              fileName,
              fileSize: Number(msg.fileSize || 0),
              downloadPath,
              hasPin,
              encrypted,
              saveStatus: hasPin ? 'Enter the transfer PIN to save this file.' : 'Saving to Downloads…',
            });
            if (downloadPath.startsWith('/d/') && (!hasPin || window.sagesendDesktop)) {
              void saveIncomingToDownloads(
                downloadPath,
                fileName,
                hasPin,
                encrypted,
              );
            }
            playChime('offer', chimeRef.current);
            return;
          }

          if (msg.type === 'transfer:accept') {
            const batch = outgoingBatchesRef.current.get(msg.offerId);
            if (batch) {
              outgoingBatchesRef.current.delete(msg.offerId);
              batch.files.forEach((qf, idx) => {
                const trId = batch.transferIds[idx];
                streamFileTransfer(
                  trId,
                  qf.file,
                  batch.mode,
                  batch.targetPeerId,
                  batch.targetPeerName,
                  batch.options
                );
              });
            }
            return;
          }

          if (msg.type === 'transfer:decline') {
            const batch = outgoingBatchesRef.current.get(msg.offerId);
            if (batch) {
              outgoingBatchesRef.current.delete(msg.offerId);
              setTransfers((prev) =>
                prev.map((t) =>
                  batch.transferIds.includes(t.id)
                    ? { ...t, status: 'declined', errorMessage: 'Declined by recipient' }
                    : t
                )
              );
            }
            return;
          }

          if (msg.type === 'transfer:progress') {
            setTransfers((prev) => {
              const exists = prev.some((t) => t.id === `rx-${msg.transferId}`);
              if (exists) {
                return prev.map((t) =>
                  t.id === `rx-${msg.transferId}`
                    ? {
                        ...t,
                        status: 'uploading',
                        progress: msg.progress,
                        bytesTransferred: msg.bytesTransferred,
                        speedMbps: msg.speedMbps || 0,
                      }
                    : t
                );
              }
              return [
                {
                  id: `rx-${msg.transferId}`,
                  fileName: msg.fileName,
                  fileSize: msg.fileSize,
                  mimeType: msg.mimeType || 'application/octet-stream',
                  direction: 'receive',
                  peerId: msg.fromPeerId,
                  peerName: msg.senderName || 'Remote Peer',
                  mode: msg.mode || 'lan-wifi',
                  status: 'uploading',
                  progress: msg.progress || 0,
                  bytesTransferred: msg.bytesTransferred || 0,
                  speedMbps: msg.speedMbps || 0,
                  etaSeconds: null,
                  encrypted: Boolean(msg.encrypted),
                  startedAt: Date.now(),
                },
                ...prev,
              ];
            });
            return;
          }

          if (msg.type === 'transfer:ready') {
            playChime('complete', chimeRef.current);
            const rxId = `rx-${msg.transferId}`;
            setTransfers((prev) => {
              const exists = prev.some((t) => t.id === rxId);
              if (exists) {
                return prev.map((t) =>
                  t.id === rxId
                    ? {
                        ...t,
                        status: 'completed',
                        progress: 100,
                        bytesTransferred: msg.fileSize,
                        downloadUrl: msg.downloadUrl,
                        sha256: msg.sha256,
                        encrypted: Boolean(msg.encrypted),
                        encryptionAlg: msg.encryptionAlg,
                        kdfSalt: msg.kdfSalt,
                      }
                    : t
                );
              }
              return [
                {
                  id: rxId,
                  fileName: msg.fileName,
                  fileSize: msg.fileSize,
                  mimeType: msg.mimeType || 'application/octet-stream',
                  direction: 'receive',
                  peerId: msg.fromPeerId,
                  peerName: msg.senderName || 'Remote Peer',
                  mode: msg.mode || 'lan-wifi',
                  status: 'completed',
                  progress: 100,
                  bytesTransferred: msg.fileSize,
                  speedMbps: 0,
                  etaSeconds: 0,
                  downloadUrl: msg.downloadUrl,
                  sha256: msg.sha256,
                  encrypted: Boolean(msg.encrypted),
                  encryptionAlg: msg.encryptionAlg,
                  kdfSalt: msg.kdfSalt,
                  startedAt: Date.now(),
                },
                ...prev,
              ];
            });
            recordHistory({
              id: rxId,
              fileName: msg.fileName,
              fileSize: msg.fileSize,
              mimeType: msg.mimeType || 'application/octet-stream',
              direction: 'receive',
              peerName: msg.senderName || 'Remote Peer',
              mode: msg.mode || 'lan-wifi',
              sha256: msg.sha256,
              downloadUrl: msg.downloadUrl,
              encrypted: Boolean(msg.encrypted),
              kdfSalt: msg.kdfSalt,
              completedAt: Date.now(),
            });
            fetchLinks();
            return;
          }

          if (msg.type === 'clipboard:beam') {
            playChime('offer', chimeRef.current);
            setClipboardItems((prev) => [
              {
                id: crypto.randomUUID(),
                fromName: msg.fromName || 'Remote Peer',
                fromPlatform: msg.fromPlatform || 'Web',
                text: String(msg.text || ''),
                timestamp: Date.now(),
                direction: 'received',
              },
              ...prev,
            ]);
          }
        } catch {
          // Ignore malformed ws messages
        }
      };

      socket.onclose = () => {
        setWsConnected(false);
        setRttMs(null);
        if (pingInterval) window.clearInterval(pingInterval);
        if (!closed) {
          reconnectTimer = window.setTimeout(connect, 2000);
        }
      };
    };

    connect();

    return () => {
      closed = true;
      if (pingInterval) window.clearInterval(pingInterval);
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      wsRef.current?.close();
    };
  }, [fetchHotspots, fetchLinks, fetchNetworkInfo, recordHistory, streamFileTransfer]);

  const handleUpdateLocalDevice = (
    patch: Partial<{
      name: string;
      platform: PlatformKind;
      transport: TransportMode;
      visibility: VisibilityMode;
      pairCode: string;
    }>
  ) => {
    setLocalDevice((prev) => {
      const next = { ...prev, ...patch };
      if (patch.name) {
        window.localStorage.setItem('sagesend_device_name', patch.name);
      }
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(
          JSON.stringify({
            type: 'peer:update',
            ...next,
          })
        );
      }
      return next;
    });
  };

  const handleRegeneratePairCode = () => {
    const nextCode = generateRandomPairKey();
    handleUpdateLocalDevice({ pairCode: nextCode });
    setPairFeedback({
      tone: 'neutral',
      text: `Generated new pairing key ${nextCode.slice(0, 3)} ${nextCode.slice(3)}.`,
    });
  };

  const handleToggleTarget = (targetId: string) => {
    if (targetId === 'http-vault') {
      setSelectedTargetIds(['http-vault']);
      return;
    }
    setSelectedTargetIds((prev) => {
      const onlyPeers = prev.filter((id) => id !== 'http-vault');
      if (onlyPeers.includes(targetId)) {
        const remaining = onlyPeers.filter((id) => id !== targetId);
        return remaining.length > 0 ? remaining : ['http-vault'];
      }
      return [...onlyPeers, targetId];
    });
  };

  const handleAddFiles = useCallback((fileList: FileList | File[]) => {
    const incoming = Array.from(fileList).map((file) => ({
      id: crypto.randomUUID(),
      file,
      name: (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name,
      size: file.size,
      type: file.type || 'application/octet-stream',
    }));
    setQueuedFiles((prev) => [...prev, ...incoming]);
  }, []);

  const launchFiles = useCallback(
    async (filesToSend: QueuedFile[], options: TransferStartOptions) => {
      const targetPeers = peers.filter(
        (p) => selectedTargetIds.includes(p.id) && p.id !== localDevice.id
      );

      if (targetPeers.length > 0 && wsRef.current?.readyState === WebSocket.OPEN) {
        for (const targetPeer of targetPeers) {
          const offerId = crypto.randomUUID();
          const transferIds = filesToSend.map(() => crypto.randomUUID());

          const newTransfers: ActiveTransfer[] = filesToSend.map((qf, idx) => ({
            id: transferIds[idx],
            fileName: qf.name,
            fileSize: qf.size,
            mimeType: qf.type,
            direction: 'send',
            peerId: targetPeer.id,
            peerName: targetPeer.name,
            mode: localDevice.transport,
            status: 'awaiting-accept',
            progress: 0,
            bytesTransferred: 0,
            speedMbps: 0,
            etaSeconds: null,
            encrypted: options.encrypt,
            startedAt: Date.now(),
          }));

          setTransfers((prev) => [...newTransfers, ...prev]);

          outgoingBatchesRef.current.set(offerId, {
            offerId,
            targetPeerId: targetPeer.id,
            targetPeerName: targetPeer.name,
            mode: localDevice.transport,
            files: filesToSend,
            transferIds,
            options,
          });

          wsRef.current.send(
            JSON.stringify({
              type: 'transfer:offer',
              offerId,
              targetPeerId: targetPeer.id,
              fromPeerName: localDevice.name,
              fromPlatform: localDevice.platform,
              mode: localDevice.transport,
              sasCode: generateSasCode(),
              encrypted: options.encrypt,
              files: filesToSend.map((f) => ({ name: f.name, size: f.size, type: f.type })),
            })
          );
        }
      } else {
        // Direct Local HTTP URL & QR Vault stream
        const newTransfers: ActiveTransfer[] = filesToSend.map((qf) => ({
          id: crypto.randomUUID(),
          fileName: qf.name,
          fileSize: qf.size,
          mimeType: qf.type,
          direction: 'send',
          peerName: 'Local HTTP Vault',
          mode: localDevice.transport,
          status: 'uploading',
          progress: 0,
          bytesTransferred: 0,
          speedMbps: 0,
          etaSeconds: null,
          encrypted: options.encrypt,
          startedAt: Date.now(),
        }));

        setTransfers((prev) => [...newTransfers, ...prev]);

        const uploadedIds = await Promise.all(
          filesToSend.map((qf, idx) =>
            streamFileTransfer(
              newTransfers[idx].id,
              qf.file,
              localDevice.transport,
              undefined,
              'Local HTTP Vault',
              options
            )
          )
        );

        const completedFileIds = uploadedIds.filter((id): id is string => Boolean(id));
        if (options.bundleAsZip && !options.encrypt && completedFileIds.length > 1) {
          try {
            const bundleRes = await fetch('/api/bundles', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                fileIds: completedFileIds,
                bundleName: `SageSend-${completedFileIds.length}files.zip`,
                mode: localDevice.transport,
                senderPeerId: localDevice.id,
                senderName: localDevice.name,
                pin: options.pin,
                maxDownloads: options.maxDownloads,
                expiresInMinutes: options.expiresInMinutes,
              }),
            });
            if (bundleRes.ok) {
              const { link } = await bundleRes.json();
              const bundleId = crypto.randomUUID();
              setTransfers((prev) => [
                {
                  id: bundleId,
                  fileName: link.fileName,
                  fileSize: link.fileSize,
                  mimeType: 'application/zip',
                  direction: 'send',
                  peerName: 'Streaming ZIP Bundle',
                  mode: localDevice.transport,
                  status: 'completed',
                  progress: 100,
                  bytesTransferred: link.fileSize,
                  speedMbps: 0,
                  etaSeconds: 0,
                  downloadUrl: link.downloadPath,
                  isBundle: true,
                  bundleFileCount: link.bundleFileCount,
                  startedAt: Date.now(),
                },
                ...prev,
              ]);
              recordHistory({
                id: bundleId,
                fileName: link.fileName,
                fileSize: link.fileSize,
                mimeType: 'application/zip',
                direction: 'send',
                peerName: 'Streaming ZIP Bundle',
                mode: localDevice.transport,
                downloadUrl: link.downloadPath,
                isBundle: true,
                completedAt: Date.now(),
              });
              fetchLinks();
            }
          } catch {
            // Individual HTTP links are still available
          }
        }
      }
    },
    [fetchLinks, localDevice.id, localDevice.name, localDevice.platform, localDevice.transport, peers, recordHistory, selectedTargetIds, streamFileTransfer]
  );

  const handleStartTransfer = (options: TransferStartOptions) => {
    if (queuedFiles.length === 0) return;
    const filesToSend = [...queuedFiles];
    setQueuedFiles([]);
    launchFiles(filesToSend, options);
  };

  const handleAutoBeamFiles = useCallback(
    (files: File[], options: TransferStartOptions) => {
      if (files.length === 0) return;
      const wrapped: QueuedFile[] = files.map((file) => ({
        id: crypto.randomUUID(),
        file,
        name: file.name,
        size: file.size,
        type: file.type || 'application/octet-stream',
      }));
      launchFiles(wrapped, options);
    },
    [launchFiles]
  );

  const handlePauseTransfer = (id: string) => {
    const ctrl = controllersRef.current.get(id);
    if (ctrl) ctrl.paused = true;
  };

  const handleResumeTransfer = (id: string) => {
    const ctrl = controllersRef.current.get(id);
    if (ctrl) {
      ctrl.paused = false;
      ctrl.resumeResolver?.();
      ctrl.resumeResolver = undefined;
    }
  };

  const handleCancelTransfer = (id: string) => {
    const ctrl = controllersRef.current.get(id);
    if (ctrl) {
      ctrl.cancelled = true;
      ctrl.paused = false;
      ctrl.resumeResolver?.();
    } else {
      setTransfers((prev) => prev.filter((t) => t.id !== id));
    }
  };

  const handleAcceptOffer = (offer: IncomingOffer) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({
          type: 'transfer:accept',
          offerId: offer.offerId,
          targetPeerId: offer.fromPeerId,
        })
      );
    }
    setIncomingOffer(null);
  };

  const handleDeclineOffer = (offer: IncomingOffer) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({
          type: 'transfer:decline',
          offerId: offer.offerId,
          targetPeerId: offer.fromPeerId,
        })
      );
    }
    setIncomingOffer(null);
  };

  const handleSubmitPairCode = (code: string, mode: PairingMode) => {
    if (code === localDevice.pairCode) {
      setPairFeedback({ tone: 'error', text: 'Cannot pair a device with its own code.' });
      return;
    }
    if (wsRef.current?.readyState !== WebSocket.OPEN) {
      setPairFeedback({
        tone: 'error',
        text: 'Not connected to the SageSend coordinator. Join the same hotspot and retry.',
      });
      return;
    }
    wsRef.current.send(
      JSON.stringify({
        type: 'pair:request',
        targetPairCode: code,
        pairingMode: mode,
        autoPair: false,
      })
    );
  };

  const handleRadarPeerTap = (peer: PeerDevice) => {
    if (peer.isPaired) {
      setSelectedTargetIds([peer.id]);
      setActiveNav('transfer');
      return;
    }
    if (!wsConnected) {
      setPairFeedback({
        tone: 'error',
        text: 'Waiting for the desktop coordinator. Join the same hotspot and try again.',
      });
      setPairModalOpen(true);
      return;
    }
    if (!/^\d{6}$/.test(peer.pairCode)) {
      setPairFeedback({
        tone: 'error',
        text: 'This device has no valid pairing code. Reconnect and try again.',
      });
      return;
    }

    setPairFeedback(null);
    setPairModalOpen(true);
    handleSubmitPairCode(peer.pairCode, 'hotspot-lan');
  };

  const handleAcceptPair = (req: IncomingPairRequest) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({
          type: 'pair:accept',
          requestId: req.requestId,
          targetPeerId: req.fromPeerId,
          pairingMode: req.pairingMode,
        })
      );
    }
    setIncomingPairRequest(null);
  };

  const handleDeclinePair = (req: IncomingPairRequest) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({
          type: 'pair:decline',
          requestId: req.requestId,
          targetPeerId: req.fromPeerId,
        })
      );
    }
    setIncomingPairRequest(null);
  };

  const handleUnpairPeer = (peerId: string) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({
          type: 'pair:unpair',
          targetPeerId: peerId,
        })
      );
    }
  };

  const handleSaveAndShareHotspot = async (config: CustomHotspotConfig) => {
    const normalized: CustomHotspotConfig = {
      ...config,
      ownerPeerId: localDevice.id,
      ownerName: localDevice.name,
      pairCode: localDevice.pairCode,
    };
    const response = await fetch('/api/hotspot', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(normalized),
    });
    const result = await response.json().catch(() => null);
    if (!response.ok) {
      throw new Error(
        typeof result?.error === 'string'
          ? result.error
          : `Hotspot profile could not be published (HTTP ${response.status}).`,
      );
    }

    setCustomHotspot(normalized);
    try {
      window.localStorage.setItem(HOTSPOT_STORAGE_KEY, JSON.stringify(normalized));
    } catch {
      // Ignore quota errors
    }
    await fetchHotspots();
  };

  const handleStopSharingHotspot = async () => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'hotspot:clear' }));
    } else {
      const response = await fetch(
        `/api/hotspot/${encodeURIComponent(localDevice.id)}`,
        { method: 'DELETE' }
      );
      if (!response.ok) {
        throw new Error(`Could not stop sharing the Wi-Fi profile (HTTP ${response.status}).`);
      }
    }
  };

  const handleConnectToHotspot = (hotspot: CustomHotspotConfig) => {
    if (hotspot.password) {
      navigator.clipboard?.writeText(hotspot.password).catch(() => {});
    }
    handleUpdateLocalDevice({ transport: hotspot.sendingProfile || 'lan-wifi' });
    if (hotspot.ownerPeerId && hotspot.ownerPeerId !== localDevice.id) {
      setSelectedTargetIds([hotspot.ownerPeerId]);
    }
    setPairFeedback({
      tone: 'neutral',
      text: `Wi-Fi details copied for ${hotspot.ssid}. Join it in system Wi-Fi settings first, then tap the device on Radar to request pairing.`,
    });
  };

  const handleRevokeLink = async (token: string) => {
    try {
      await fetch(`/api/links/${token}`, { method: 'DELETE' });
      fetchLinks();
    } catch {
      // Ignore
    }
  };

  const handleBeamText = (targetPeerId: string, text: string) => {
    const target = peers.find((p) => p.id === targetPeerId);
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({
          type: 'clipboard:beam',
          targetPeerId,
          fromName: localDevice.name,
          fromPlatform: localDevice.platform,
          text,
        })
      );
      setClipboardItems((prev) => [
        {
          id: crypto.randomUUID(),
          fromName: target?.name || 'Peer',
          fromPlatform: target?.platform || 'Web',
          text,
          timestamp: Date.now(),
          direction: 'sent',
        },
        ...prev,
      ]);
    }
  };

  const saveIncomingToDownloads = async (
    downloadPath: string,
    fileName: string,
    hasPin: boolean,
    encrypted: boolean,
  ) => {
    const desktop = window.sagesendDesktop;

    const downloadUrl = new URL(downloadPath, window.location.origin);
    if (hasPin) {
      const pin = window.prompt(`Enter the transfer PIN for ${fileName}`);
      if (pin === null) {
        setIncomingTransferReady((current) =>
          current ? { ...current, saveStatus: 'Save cancelled.' } : current,
        );
        return;
      }
      downloadUrl.searchParams.set('pin', pin);
    }

    try {
      if (desktop) {
        const result = await desktop.saveToDownloads({
          url: downloadUrl.toString(),
          fileName,
        });
        setIncomingTransferReady((current) =>
          current
            ? {
                ...current,
                saveStatus: result.canceled
                  ? 'Save cancelled.'
                  : `Saved ${encrypted ? 'encrypted ' : ''}${result.fileName || fileName} to Downloads.`,
              }
            : current,
        );
        return;
      }

      const link = document.createElement('a');
      link.href = downloadUrl.toString();
      link.download = fileName;
      link.hidden = true;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setIncomingTransferReady((current) =>
        current
          ? {
              ...current,
              saveStatus:
                'Download started. Your browser saves to its configured Downloads folder.',
            }
          : current,
      );
    } catch (error) {
      setIncomingTransferReady((current) =>
        current
          ? {
              ...current,
              saveStatus:
                error instanceof Error ? error.message : 'Could not save this file.',
            }
          : current,
      );
    }
  };

  const navItems = [
    { id: 'transfer', label: 'Transfer' },
    { id: 'links', label: 'HTTP Links' },
    { id: 'clipboard', label: 'Clipboard' },
    { id: 'history', label: 'History' },
    { id: 'blueprint', label: 'Blueprint' },
  ] as const;

  return (
    <div className="min-h-screen bg-[#F7F4ED] text-[#111110] dark:bg-[#000000] dark:text-[#F5F1E8] transition-colors duration-200">
      {/* Top Bar Contract: Zone 1 (Wordmark) — Zone 2 (5 Nav Links) — Zone 3 (1 Primary Action) */}
      <header className="border-b border-[#E2DDD2] dark:border-[#1F1F1E]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => setActiveNav('transfer')}
            className="font-display text-xl font-bold tracking-tight text-[#111110] dark:text-[#F5F1E8] whitespace-nowrap shrink-0 cursor-pointer"
          >
            SageSend
          </button>

          <nav aria-label="Primary navigation" className="hidden md:flex items-center gap-7 text-sm font-medium">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveNav(item.id)}
                className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors cursor-pointer ${
                  activeNav === item.id
                    ? 'border-[#4169E1] text-[#3156C6] dark:border-[#4169E1] dark:text-[#7C9BFF]'
                    : 'border-transparent text-[#6B675E] dark:text-[#9A958B] hover:text-[#111110] dark:hover:text-[#F5F1E8]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          {/* Primary Header Action: Warm Ivory / Pure Black Theme Switch */}
          <button
            type="button"
            onClick={() => setIsDark((prev) => !prev)}
            aria-label={isDark ? 'Switch to Warm Ivory light mode' : 'Switch to Pure Black dark mode'}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-xl bg-[#4169E1] text-[#F7F4ED] hover:bg-[#3156C6] dark:bg-[#4169E1] dark:text-white dark:hover:bg-[#3156C6] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {isDark ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            <span>{isDark ? 'Warm Ivory' : 'Pure Black'}</span>
          </button>
        </div>

        {/* Mobile Nav Strip */}
        <div className="md:hidden border-t border-[#E2DDD2] dark:border-[#1F1F1E] px-4 py-2 flex items-center gap-4 overflow-x-auto">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveNav(item.id)}
              className={`text-xs font-medium whitespace-nowrap shrink-0 py-1 border-b-2 cursor-pointer ${
                activeNav === item.id
                  ? 'border-[#4169E1] text-[#3156C6] dark:border-[#4169E1] dark:text-[#7C9BFF]'
                  : 'border-transparent text-[#6B675E] dark:text-[#9A958B]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-8">
        {hotspotPingNotice && (
          <div
            role="status"
            aria-live="polite"
            className="mb-6 rounded-2xl border border-[#D8D1C3] bg-[#FAF8F3] dark:border-[#242422] dark:bg-[#0A0A0A] px-4 py-3.5 flex flex-wrap items-center justify-between gap-3"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-[#4169E1] text-[#F7F4ED] dark:bg-[#4169E1] dark:text-white flex items-center justify-center shrink-0">
                <Wifi className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold text-[#111110] dark:text-[#F5F1E8] truncate">
                    Hotspot active: {hotspotPingNotice.ssid}
                  </span>
                  <span className="font-mono-tabular text-xs text-[#6B675E] dark:text-[#9A958B]">
                    ({hotspotPingNotice.hostIp})
                  </span>
                </div>
                <p className="text-xs text-[#6B675E] dark:text-[#9A958B] truncate">
                  {hotspotPingNotice.ownerName}
                  {hotspotPingNotice.interfaceName ? ` · ${hotspotPingNotice.interfaceName}` : ''}
                  {' · '}
                  {hotspotPingNotice.source === 'system-settings'
                    ? 'Detected from Phone Settings'
                    : 'Started in SageSend'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {hotspotPingNotice.ownerPeerId !== localDevice.id && (
                <button
                  type="button"
                  onClick={() => {
                    const matched = sharedHotspots.find(
                      (h) =>
                        h.ownerPeerId === hotspotPingNotice.ownerPeerId ||
                        h.ssid === hotspotPingNotice.ssid
                    );
                    handleConnectToHotspot(
                      matched || {
                        ownerPeerId: hotspotPingNotice.ownerPeerId,
                        ownerName: hotspotPingNotice.ownerName,
                        pairCode: hotspotPingNotice.pairCode,
                        ssid: hotspotPingNotice.ssid,
                        password: '',
                        security: 'WPA',
                        hidden: false,
                        band: '5GHz',
                        hostIp: hotspotPingNotice.hostIp,
                        sendingProfile: 'lan-wifi',
                        phoneHotspotActive: true,
                      }
                    );
                    setHotspotModalOpen(true);
                  }}
                  className="px-3.5 py-1.5 text-xs font-semibold rounded-xl bg-[#4169E1] text-[#F7F4ED] hover:bg-[#3156C6] dark:bg-[#4169E1] dark:text-white dark:hover:bg-[#3156C6] transition-colors cursor-pointer"
                >
                  Connect
                </button>
              )}
              <button
                type="button"
                onClick={() => setHotspotModalOpen(true)}
                className="px-3 py-1.5 text-xs font-medium rounded-xl border border-[#E2DDD2] text-[#111110] hover:bg-[#EFECE4] dark:border-[#242422] dark:text-[#F5F1E8] dark:hover:bg-[#171715] transition-colors cursor-pointer"
              >
                Open Hotspot
              </button>
              <button
                type="button"
                aria-label="Dismiss hotspot notification"
                onClick={() => setHotspotPingNotice(null)}
                className="p-1.5 rounded-xl text-[#6B675E] hover:text-[#111110] dark:text-[#9A958B] dark:hover:text-[#F5F1E8] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {activeNav === 'transfer' && (
          <RadarWorkspace
            isDark={isDark}
            localDevice={localDevice}
            onUpdateLocalDevice={handleUpdateLocalDevice}
            onOpenPairModal={() => {
              setPairFeedback(null);
              setPairModalOpen(true);
            }}
            onOpenHotspotModal={() => setHotspotModalOpen(true)}
            sharedHotspotsCount={sharedHotspots.filter((h) => h.ownerPeerId !== localDevice.id).length}
            isSharingHotspot={sharedHotspots.some((h) => h.ownerPeerId === localDevice.id)}
            peers={peers}
            selectedTargetIds={selectedTargetIds}
            onPeerTap={handleRadarPeerTap}
            onToggleTarget={handleToggleTarget}
            queuedFiles={queuedFiles}
            onAddFiles={handleAddFiles}
            onRemoveQueuedFile={(id) => setQueuedFiles((prev) => prev.filter((f) => f.id !== id))}
            onClearQueue={() => setQueuedFiles([])}
            transfers={transfers}
            onStartTransfer={handleStartTransfer}
            onAutoBeamFiles={handleAutoBeamFiles}
            onPauseTransfer={handlePauseTransfer}
            onResumeTransfer={handleResumeTransfer}
            onCancelTransfer={handleCancelTransfer}
            onPreview={setPreviewTarget}
            networkInfo={networkInfo}
            wsConnected={wsConnected}
            rttMs={rttMs}
            chimeEnabled={chimeEnabled}
            onToggleChime={() => setChimeEnabled((prev) => !prev)}
          />
        )}

        {activeNav === 'links' && (
          <HttpLinksView
            isDark={isDark}
            links={shareLinks}
            networkInfo={networkInfo}
            onRefresh={fetchLinks}
            onRevoke={handleRevokeLink}
            onPreview={setPreviewTarget}
            onGoToTransfer={() => setActiveNav('transfer')}
          />
        )}

        {activeNav === 'clipboard' && (
          <ClipboardBeamView
            localDeviceId={localDevice.id}
            peers={peers}
            items={clipboardItems}
            onBeamText={handleBeamText}
            onClearItems={() => setClipboardItems([])}
          />
        )}

        {activeNav === 'history' && (
          <HistoryView
            entries={historyEntries}
            onClearHistory={() => {
              setHistoryEntries([]);
              window.localStorage.removeItem(HISTORY_STORAGE_KEY);
            }}
            onPreview={setPreviewTarget}
            onGoToTransfer={() => setActiveNav('transfer')}
          />
        )}

        {activeNav === 'blueprint' && <StackBlueprintView />}
      </main>

      {!pairModalOpen && pairFeedback?.tone === 'success' && (
        <div
          role="status"
          className="fixed bottom-5 right-5 z-50 max-w-sm rounded-xl border border-[#D5CFC2] bg-[#FAF8F3] px-4 py-3 text-xs text-[#111110] shadow-lg dark:border-[#262624] dark:bg-[#0A0A0A] dark:text-[#F5F1E8]"
        >
          {pairFeedback.text}
        </div>
      )}

      <PairDeviceModal
        open={pairModalOpen}
        isDark={isDark}
        localPairCode={localDevice.pairCode}
        localDeviceName={localDevice.name}
        networkInfo={networkInfo}
        coordinatorConnected={wsConnected}
        onlinePeers={peers.filter((p) => p.id !== localDevice.id && !p.isPaired)}
        pairedPeers={peers.filter((p) => p.id !== localDevice.id && p.isPaired)}
        pairFeedback={pairFeedback}
        onClose={() => setPairModalOpen(false)}
        onRegenerateCode={handleRegeneratePairCode}
        onSubmitPairCode={handleSubmitPairCode}
        onUnpairPeer={handleUnpairPeer}
        onSelectTarget={(peerId) => {
          setSelectedTargetIds([peerId]);
          setPairModalOpen(false);
          setActiveNav('transfer');
        }}
      />

      <CustomHotspotModal
        open={hotspotModalOpen}
        isDark={isDark}
        localDevice={localDevice}
        activeTransport={localDevice.transport}
        myHotspot={customHotspot}
        sharedHotspots={sharedHotspots}
        isSharingOwn={sharedHotspots.some((h) => h.ownerPeerId === localDevice.id)}
        onClose={() => setHotspotModalOpen(false)}
        onSaveAndShare={handleSaveAndShareHotspot}
        onStopSharing={handleStopSharingHotspot}
        onConnectToHotspot={handleConnectToHotspot}
      />

      <IncomingPairModal
        request={incomingPairRequest}
        onAccept={handleAcceptPair}
        onDecline={handleDeclinePair}
      />

      <IncomingOfferModal
        offer={incomingOffer}
        onAccept={handleAcceptOffer}
        onDecline={handleDeclineOffer}
      />

      {incomingTransferReady && (
        <div className="fixed bottom-5 right-5 z-50 w-[min(24rem,calc(100vw-2.5rem))] rounded-xl border border-[#D5CFC2] dark:border-[#262624] bg-[#FAF8F3] dark:bg-[#0A0A0A] p-4 shadow-xl">
          <div className="text-sm font-semibold text-[#111110] dark:text-[#F5F1E8]">
            File received from {incomingTransferReady.fromPeerName}
          </div>
          <p className="mt-1 truncate text-xs text-[#6B675E] dark:text-[#9A958B]">
            {incomingTransferReady.fileName} · {formatBytes(incomingTransferReady.fileSize)}
          </p>
          {incomingTransferReady.saveStatus && (
            <p className="mt-1 text-xs text-[#6B675E] dark:text-[#9A958B]" role="status">
              {incomingTransferReady.saveStatus}
            </p>
          )}
          <div className="mt-3 flex justify-end gap-2">
            {incomingTransferReady.hasPin && (
              <button
                type="button"
                onClick={() =>
                  void saveIncomingToDownloads(
                    incomingTransferReady.downloadPath,
                    incomingTransferReady.fileName,
                    true,
                    incomingTransferReady.encrypted,
                  )
                }
                className="rounded-lg bg-[#4169E1] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#3156C6]"
              >
                Save to Downloads
              </button>
            )}
            <button
              type="button"
              onClick={() => setIncomingTransferReady(null)}
              className="rounded-lg px-3 py-1.5 text-xs text-[#6B675E] dark:text-[#9A958B] hover:bg-[#EFEAE0] dark:hover:bg-[#141414]"
            >
              Dismiss
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveNav('links');
                setIncomingTransferReady(null);
                void fetchLinks();
              }}
              className="rounded-lg bg-[#4169E1] px-3 py-1.5 text-xs font-semibold text-[#F7F4ED] dark:bg-[#4169E1] dark:text-white"
            >
              View received files
            </button>
          </div>
        </div>
      )}

      <MediaPreviewModal
        target={previewTarget}
        defaultPassphrase={localDevice.pairCode}
        onClose={() => setPreviewTarget(null)}
      />
    </div>
  );
}

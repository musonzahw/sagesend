import { PlatformKind, TransportMode } from '../types/transfer';

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const exp = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / Math.pow(1024, exp);
  return `${value >= 100 || exp === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[exp]}`;
}

export function formatDuration(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds) || seconds < 0) return '--';
  if (seconds < 60) return `${Math.ceil(seconds)}s`;
  const mins = Math.floor(seconds / 60);
  const secs = Math.ceil(seconds % 60);
  return `${mins}m ${secs}s`;
}

export function generateSasCode(): string {
  return String(Math.floor(1000 + Math.random() * 9000));
}

export function generateRandomPairKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    return String(100000 + (arr[0] % 900000));
  }
  return String(Math.floor(100000 + Math.random() * 900000));
}

export function detectPlatform(): PlatformKind {
  if (typeof navigator === 'undefined') return 'Web';
  const ua = navigator.userAgent.toLowerCase();
  if (/iphone|ipad|ipod/.test(ua)) return 'iOS';
  if (/android/.test(ua)) return 'Android';
  if (/mac os x|macintosh/.test(ua)) return 'macOS';
  if (/windows/.test(ua)) return 'Windows';
  if (/linux/.test(ua)) return 'Linux';
  return 'Web';
}

export function getInitialDeviceName(platform: PlatformKind): string {
  if (typeof window === 'undefined') return `${platform} Node`;
  const params = new URLSearchParams(window.location.search);
  const override = params.get('device');
  if (override && override.trim()) return override.trim().slice(0, 32);

  const saved = window.localStorage.getItem('sagesend_device_name');
  if (saved && saved.trim()) return saved.trim().slice(0, 32);

  const suffix = Math.floor(100 + Math.random() * 899);
  return `${platform}-${suffix}`;
}

export interface TransportSpec {
  id: TransportMode;
  label: string;
  shortLabel: string;
  protocol: string;
  chunkBytes: number;
  summary: string;
}

export const TRANSPORT_SPECS: Record<TransportMode, TransportSpec> = {
  'lan-wifi': {
    id: 'lan-wifi',
    label: 'Private LAN',
    shortLabel: 'LAN',
    protocol: 'QUIC + Direct TCP · 8 MB chunks',
    chunkBytes: 8 * 1024 * 1024,
    summary: 'Zero-cloud direct local subnet streaming optimized for multi-gigabyte files.',
  },
  'wifi-http': {
    id: 'wifi-http',
    label: 'Wi-Fi HTTP URL',
    shortLabel: 'HTTP',
    protocol: 'HTTP/1.1 Range · 4 MB chunks',
    chunkBytes: 4 * 1024 * 1024,
    summary: 'Spawns an instant local HTTP URL and QR code for any device browser.',
  },
  bluetooth: {
    id: 'bluetooth',
    label: 'Bluetooth Mode',
    shortLabel: 'BLE',
    protocol: 'BLE GATT + Wi-Fi Handoff · 512 KB MTU',
    chunkBytes: 512 * 1024,
    summary: 'Low-energy proximity pairing with PIN verification and small-packet safety.',
  },
  hybrid: {
    id: 'hybrid',
    label: 'Hybrid Bond',
    shortLabel: 'Hybrid',
    protocol: 'Parallel LAN + HTTP Fallback · 12 MB chunks',
    chunkBytes: 12 * 1024 * 1024,
    summary: 'Combines mDNS peer push with a resumable local HTTP backup link.',
  },
};

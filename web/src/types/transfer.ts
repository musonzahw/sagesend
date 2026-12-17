export type TransportMode = 'lan-wifi' | 'wifi-http' | 'bluetooth' | 'hybrid';
export type PairingMode = 'qr-code' | 'bluetooth' | 'hotspot-lan';
export type VisibilityMode = 'everyone' | 'contacts' | 'hidden';
export type PlatformKind = 'Windows' | 'macOS' | 'Linux' | 'iOS' | 'Android' | 'Web';
export type NavSection = 'transfer' | 'links' | 'clipboard' | 'history' | 'blueprint';

export interface PeerDevice {
  id: string;
  name: string;
  platform: PlatformKind;
  transport: TransportMode;
  visibility: VisibilityMode;
  pairCode: string;
  isPaired?: boolean;
  ip: string;
  connectedAt: number;
  lastSeen: number;
}

export interface IncomingPairRequest {
  requestId: string;
  fromPeerId: string;
  fromName: string;
  fromPlatform: PlatformKind;
  fromPairCode: string;
  pairingMode: PairingMode;
  linkKey: string;
}

export interface QueuedFile {
  id: string;
  file: File;
  name: string;
  size: number;
  type: string;
  sha256?: string;
}

export interface ActiveTransfer {
  id: string;
  fileName: string;
  fileSize: number;
  mimeType?: string;
  direction: 'send' | 'receive';
  peerId?: string;
  peerName: string;
  mode: TransportMode;
  status: 'awaiting-accept' | 'uploading' | 'paused' | 'assembling' | 'completed' | 'declined' | 'cancelled' | 'error';
  progress: number;
  bytesTransferred: number;
  speedMbps: number;
  etaSeconds: number | null;
  downloadUrl?: string;
  sha256?: string;
  encrypted?: boolean;
  encryptionAlg?: string;
  kdfSalt?: string;
  isBundle?: boolean;
  bundleFileCount?: number;
  errorMessage?: string;
  startedAt: number;
}

export interface IncomingOffer {
  offerId: string;
  fromPeerId: string;
  fromPeerName: string;
  fromPlatform: PlatformKind;
  mode: TransportMode;
  sasCode: string;
  encrypted?: boolean;
  files: Array<{ name: string; size: number; type: string }>;
  receivedAt: number;
}

export interface ShareLinkRecord {
  fileId: string;
  token: string;
  fileName: string;
  safeName: string;
  fileSize: number;
  mimeType: string;
  mode: TransportMode;
  senderName: string;
  hasPin: boolean;
  maxDownloads: number;
  downloadCount: number;
  expiresAt: number;
  createdAt: number;
  completed: boolean;
  sha256Actual?: string;
  encrypted?: boolean;
  encryptionAlg?: string;
  kdfSalt?: string;
  isBundle?: boolean;
  bundleFileCount?: number;
  downloadPath: string;
}

export interface TransferHistoryEntry {
  id: string;
  fileName: string;
  fileSize: number;
  mimeType: string;
  direction: 'send' | 'receive';
  peerName: string;
  mode: TransportMode;
  sha256?: string;
  downloadUrl?: string;
  encrypted?: boolean;
  kdfSalt?: string;
  isBundle?: boolean;
  completedAt: number;
}

export interface ClipboardItem {
  id: string;
  fromName: string;
  fromPlatform: PlatformKind;
  text: string;
  timestamp: number;
  direction: 'sent' | 'received';
}

export interface NetworkInfo {
  port: number;
  lanIps: string[];
  origin: string;
  lanUrls: string[];
  activePeers: number;
  activeHotspots?: number;
}

export type HotspotSecurity = 'WPA' | 'WPA3' | 'nopass';
export type HotspotBand = '2.4GHz' | '5GHz';

export interface CustomHotspotConfig {
  ownerPeerId?: string;
  ownerName?: string;
  pairCode?: string;
  ssid: string;
  password: string;
  security: HotspotSecurity;
  hidden: boolean;
  band: HotspotBand;
  hostIp: string;
  sendingProfile?: TransportMode;
  phoneHotspotActive?: boolean;
  updatedAt?: number;
}

export interface HotspotPingNotice {
  active: boolean;
  ssid: string;
  hostIp: string;
  ownerPeerId: string;
  ownerName: string;
  pairCode?: string;
  interfaceName?: string;
  source: 'system-settings' | 'app';
  detectedAt: number;
}


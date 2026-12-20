import express from 'express';
import http from 'http';
import path from 'path';
import fs from 'fs';
import os from 'os';
import crypto from 'crypto';
import * as dgram from 'dgram';
import { WebSocketServer, WebSocket } from 'ws';
import swaggerUi from 'swagger-ui-express';
import { streamFilesAsZip, ZipEntrySource } from './zipStream';

const PORT = Number(process.env.PORT) || 3000;
const DISCOVERY_PORT = 53318;
const DISCOVERY_GROUP = '224.0.0.167';
const VAULT_DIR = path.join(os.tmpdir(), 'sagesend-vault');

if (!fs.existsSync(VAULT_DIR)) {
  fs.mkdirSync(VAULT_DIR, { recursive: true });
}

type TransportMode = 'lan-wifi' | 'wifi-http' | 'bluetooth' | 'hybrid';
type VisibilityMode = 'everyone' | 'contacts' | 'hidden';
type PlatformKind = 'Windows' | 'macOS' | 'Linux' | 'iOS' | 'Android' | 'Web';

interface PeerDevice {
  id: string;
  name: string;
  platform: PlatformKind;
  transport: TransportMode;
  visibility: VisibilityMode;
  pairCode: string;
  ip: string;
  connectedAt: number;
  lastSeen: number;
}

interface TransferSession {
  fileId: string;
  token: string;
  fileName: string;
  safeName: string;
  fileSize: number;
  mimeType: string;
  totalChunks: number;
  receivedChunks: Set<number>;
  bytesReceived: number;
  sha256Expected?: string;
  sha256Actual?: string;
  mode: TransportMode;
  senderPeerId: string;
  senderName: string;
  targetPeerId?: string;
  pin?: string;
  maxDownloads: number;
  downloadCount: number;
  expiresAt: number;
  createdAt: number;
  completed: boolean;
  filePath: string;
  chunksDir: string;
  encrypted?: boolean;
  encryptionAlg?: string;
  kdfSalt?: string;
  isBundle?: boolean;
  bundleFileIds?: string[];
  bundleFileCount?: number;
}

type HotspotSecurity = 'WPA' | 'WPA3' | 'nopass';
type HotspotBand = '2.4GHz' | '5GHz';

interface CustomHotspotConfig {
  ownerPeerId: string;
  ownerName: string;
  pairCode: string;
  ssid: string;
  password: string;
  security: HotspotSecurity;
  hidden: boolean;
  band: HotspotBand;
  hostIp: string;
  sendingProfile: TransportMode;
  phoneHotspotActive: boolean;
  updatedAt: number;
}

const peers = new Map<string, { device: PeerDevice; socket: WebSocket }>();
const pairedEdges = new Map<string, Set<string>>();
const pendingPairRequests = new Map<
  string,
  {
    requesterId: string;
    targetPeerId: string;
    pairingMode: string;
    linkKey: string;
    expiresAt: number;
  }
>();
const activeHotspots = new Map<string, CustomHotspotConfig>();
const transfersById = new Map<string, TransferSession>();
const transfersByToken = new Map<string, TransferSession>();

function generatePairCode(): string {
  return String(crypto.randomInt(100000, 1000000));
}

function addPairedEdge(a: string, b: string) {
  if (!pairedEdges.has(a)) pairedEdges.set(a, new Set());
  if (!pairedEdges.has(b)) pairedEdges.set(b, new Set());
  pairedEdges.get(a)!.add(b);
  pairedEdges.get(b)!.add(a);
}

function removePairedEdge(a: string, b: string) {
  pairedEdges.get(a)?.delete(b);
  pairedEdges.get(b)?.delete(a);
}

interface LanInterfaceAddress {
  name: string;
  address: string;
  netmask: string;
}

function ipv4ToUint(address: string): number | null {
  const octets = address.split('.').map(Number);
  if (
    octets.length !== 4 ||
    octets.some((octet) => !Number.isInteger(octet) || octet < 0 || octet > 255)
  ) {
    return null;
  }
  return octets.reduce((value, octet) => value * 256 + octet, 0) >>> 0;
}

function isSameIpv4Subnet(address: string, remoteAddress: string, netmask: string): boolean {
  const local = ipv4ToUint(address);
  const remote = ipv4ToUint(remoteAddress);
  const mask = ipv4ToUint(netmask);
  return (
    local !== null &&
    remote !== null &&
    mask !== null &&
    ((local & mask) >>> 0) === ((remote & mask) >>> 0)
  );
}

function getLanInterfaceAddresses(remoteAddress?: string): LanInterfaceAddress[] {
  const nets = os.networkInterfaces();
  const addresses: LanInterfaceAddress[] = [];
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if ((String(net.family) === 'IPv4' || String(net.family) === '4') && !net.internal) {
        addresses.push({ name, address: net.address, netmask: net.netmask });
      }
    }
  }
  const sameSubnet = remoteAddress
    ? addresses.filter(({ address, netmask }) =>
        isSameIpv4Subnet(address, remoteAddress, netmask)
      )
    : [];
  const virtualInterfaceName =
    /virtual|vbox|hyper-v|vmware|docker|wsl|vpn|tap|tailscale|zerotier|bluetooth/i;
  const physical = addresses.filter(
    ({ name }) => !virtualInterfaceName.test(name)
  );
  const ordered = [
    ...sameSubnet,
    ...(physical.length
      ? [...physical, ...addresses.filter(({ name }) => virtualInterfaceName.test(name))]
      : addresses),
  ];
  return [...new Map(ordered.map((entry) => [entry.address, entry])).values()];
}

function getLanAddresses(remoteAddress?: string): string[] {
  return getLanInterfaceAddresses(remoteAddress).map(({ address }) => address);
}

function sanitizeFileName(name: string): string {
  const base = path.basename(name).replace(/[^a-zA-Z0-9._-]/g, '_');
  return base || 'transfer.bin';
}

function sanitizePublicLink(t: TransferSession) {
  return {
    fileId: t.fileId,
    token: t.token,
    fileName: t.fileName,
    safeName: t.safeName,
    fileSize: t.fileSize,
    mimeType: t.mimeType,
    mode: t.mode,
    senderName: t.senderName,
    hasPin: Boolean(t.pin),
    maxDownloads: t.maxDownloads,
    downloadCount: t.downloadCount,
    expiresAt: t.expiresAt,
    createdAt: t.createdAt,
    completed: t.completed,
    sha256Actual: t.sha256Actual,
    encrypted: Boolean(t.encrypted),
    encryptionAlg: t.encryptionAlg,
    kdfSalt: t.kdfSalt,
    isBundle: Boolean(t.isBundle),
    bundleFileCount: t.bundleFileCount,
    downloadPath: `/d/${t.token}/${encodeURIComponent(t.safeName)}`,
  };
}

function broadcastPeers() {
  const allDevices = Array.from(peers.values()).map((p) => p.device);

  for (const [viewerId, entry] of peers) {
    if (entry.socket.readyState !== WebSocket.OPEN) continue;
    const viewerPairs = pairedEdges.get(viewerId);

    const visibleForViewer = allDevices
      .filter((d) => {
        if (d.id === viewerId) return true;
        if (d.visibility === 'hidden') return false;
        if (d.visibility === 'contacts') return Boolean(viewerPairs?.has(d.id));
        return true;
      })
      .map((d) => ({
        ...d,
        isPaired: Boolean(viewerPairs?.has(d.id)),
      }));

    entry.socket.send(
      JSON.stringify({
        type: 'peers:sync',
        peers: visibleForViewer,
      })
    );
  }
}

function getSortedHotspots(): CustomHotspotConfig[] {
  return Array.from(activeHotspots.values()).sort((a, b) => b.updatedAt - a.updatedAt);
}

function normalizeHotspotConfig(
  raw: Record<string, unknown>,
  fallbackOwnerPeerId: string,
  fallbackOwnerName: string,
  fallbackPairCode: string
): CustomHotspotConfig | null {
  const ssid = String(raw.ssid ?? '').trim().slice(0, 32);
  if (!ssid) return null;
  const rawSec = String(raw.security ?? 'WPA');
  const security: HotspotSecurity =
    rawSec === 'WPA3' || rawSec === 'nopass' ? rawSec : 'WPA';
  const password = security === 'nopass' ? '' : String(raw.password ?? '').slice(0, 63);
  if (security !== 'nopass' && password.length < 8) return null;
  const band: HotspotBand = raw.band === '2.4GHz' ? '2.4GHz' : '5GHz';
  const hostIp = String(raw.hostIp ?? '').trim().slice(0, 100);
  const ownerPeerId = String(raw.ownerPeerId ?? fallbackOwnerPeerId).slice(0, 64) || fallbackOwnerPeerId;
  const ownerName = String(raw.ownerName ?? fallbackOwnerName).slice(0, 40) || fallbackOwnerName;
  const pairCode = String(raw.pairCode ?? fallbackPairCode).replace(/\D/g, '').slice(0, 6) || fallbackPairCode;
  const rawProfile = String(raw.sendingProfile ?? 'lan-wifi');
  const sendingProfile: TransportMode =
    rawProfile === 'wifi-http' || rawProfile === 'bluetooth' || rawProfile === 'hybrid'
      ? rawProfile
      : 'lan-wifi';

  return {
    ownerPeerId,
    ownerName,
    pairCode,
    ssid,
    password,
    security,
    hidden: Boolean(raw.hidden),
    band,
    hostIp,
    sendingProfile,
    phoneHotspotActive: Boolean(raw.phoneHotspotActive),
    updatedAt: Date.now(),
  };
}

function broadcastHotspots() {
  const hotspots = getSortedHotspots();
  const payload = JSON.stringify({ type: 'hotspot:sync', hotspots });
  for (const entry of peers.values()) {
    if (entry.socket.readyState === WebSocket.OPEN) {
      entry.socket.send(payload);
    }
  }
}

interface HotspotPingPayload {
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

function broadcastHotspotPing(ping: HotspotPingPayload) {
  const payload = JSON.stringify({ type: 'hotspot:ping', ...ping });
  for (const entry of peers.values()) {
    if (entry.socket.readyState === WebSocket.OPEN) {
      entry.socket.send(payload);
    }
  }
}

function detectSystemHotspotInterface(): { ip: string; interfaceName: string; defaultPort: number } | null {
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    const lower = name.toLowerCase();
    const isTetherName = /(^|[\s_*])(ap\d*|softap|swlan\d*|rndis\d*|tether|bridge\d*)([\s_*]|$)/.test(lower);
    for (const net of nets[name] || []) {
      if (net.family !== 'IPv4' || net.internal) continue;
      const isHotspotGateway =
        net.address === '192.168.43.1' ||
        net.address === '172.20.10.1' ||
        net.address === '192.168.137.1';

      if (isTetherName || isHotspotGateway) {
        const defaultPort = net.address.startsWith('172.20.10.')
          ? 2006
          : net.address.startsWith('192.168.137.')
          ? 2024
          : 2001;
        return { ip: net.address, interfaceName: name, defaultPort };
      }
    }
  }
  return null;
}

function applyHotspotPing(raw: Record<string, unknown>, ownerPeerId: string, ownerName: string, pairCode?: string) {
  const active = raw.active !== false;
  const existing = activeHotspots.get(ownerPeerId);
  const ssid = String(raw.ssid ?? existing?.ssid ?? 'Phone-Hotspot').trim().slice(0, 32) || 'Phone-Hotspot';
  const hostIp =
    String(raw.hostIp ?? existing?.hostIp ?? '').trim().slice(0, 100);
  const source: 'system-settings' | 'app' = raw.source === 'app' ? 'app' : 'system-settings';
  const interfaceName = raw.interfaceName ? String(raw.interfaceName).slice(0, 32) : undefined;

  if (active) {
    const password = raw.password !== undefined ? String(raw.password) : existing?.password || '';
    const security: HotspotSecurity =
      raw.security === 'WPA3' || raw.security === 'nopass' || raw.security === 'WPA'
        ? raw.security
        : password.length >= 8
        ? existing?.security || 'WPA'
        : 'nopass';
    const nextConfig: CustomHotspotConfig = {
      ownerPeerId,
      ownerName,
      pairCode: pairCode || existing?.pairCode || generatePairCode(),
      ssid,
      password: security === 'nopass' ? '' : password,
      security,
      hidden: Boolean(raw.hidden ?? existing?.hidden ?? false),
      band: raw.band === '2.4GHz' ? '2.4GHz' : existing?.band || '5GHz',
      hostIp,
      sendingProfile: existing?.sendingProfile || 'lan-wifi',
      phoneHotspotActive: true,
      updatedAt: Date.now(),
    };
    activeHotspots.set(ownerPeerId, nextConfig);
    broadcastHotspots();
  } else if (existing) {
    activeHotspots.delete(ownerPeerId);
    broadcastHotspots();
  }

  const pingPayload: HotspotPingPayload = {
    active,
    ssid,
    hostIp,
    ownerPeerId,
    ownerName,
    pairCode: pairCode || existing?.pairCode,
    interfaceName,
    source,
    detectedAt: Date.now(),
  };
  broadcastHotspotPing(pingPayload);
  return pingPayload;
}

function sendToPeer(peerId: string, event: unknown) {
  const entry = peers.get(peerId);
  if (entry && entry.socket.readyState === WebSocket.OPEN) {
    entry.socket.send(JSON.stringify(event));
    return true;
  }
  return false;
}

function cleanupTransferFiles(session: TransferSession) {
  try {
    if (fs.existsSync(session.filePath)) fs.unlinkSync(session.filePath);
    if (fs.existsSync(session.chunksDir)) {
      fs.rmSync(session.chunksDir, { recursive: true, force: true });
    }
  } catch {
    // Ignore transient cleanup errors
  }
}

// Periodic cleanup for expired transfers
setInterval(() => {
  const now = Date.now();
  for (const [token, session] of transfersByToken.entries()) {
    if (now > session.expiresAt || (session.maxDownloads > 0 && session.downloadCount >= session.maxDownloads)) {
      cleanupTransferFiles(session);
      transfersByToken.delete(token);
      transfersById.delete(session.fileId);
    }
  }
}, 30000);

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);

  // Raw binary parser for chunk uploads
  app.use('/api/transfers/:fileId/chunk/:index', express.raw({ type: '*/*', limit: '32mb' }));
  app.use(express.json({ limit: '4mb' }));

  // Serve OpenAPI spec and interactive Swagger UI at /api/docs
  const openApiPath = path.resolve(process.cwd(), 'backend/openapi.json');
  const openApiDocument = JSON.parse(fs.readFileSync(openApiPath, 'utf-8'));
  app.get('/api/openapi.json', (_req, res) => {
    res.json(openApiDocument);
  });
  app.use(
    '/api/docs',
    swaggerUi.serve,
    swaggerUi.setup(openApiDocument, {
      customSiteTitle: 'SageSend API — Swagger UI',
    })
  );

  // Network info endpoint for real LAN HTTP URLs
  app.get('/api/network-info', (req, res) => {
    const remoteAddress = req.socket.remoteAddress?.replace(/^::ffff:/, '');
    const lanIps = getLanAddresses(remoteAddress);
    const localAddress = req.socket.localAddress?.replace(/^::ffff:/, '');
    if (localAddress && lanIps.includes(localAddress)) {
      lanIps.splice(lanIps.indexOf(localAddress), 1);
      lanIps.unshift(localAddress);
    }
    const proto = req.protocol || 'http';
    const host = req.get('host') || `localhost:${PORT}`;
    res.json({
      port: PORT,
      lanIps,
      origin: `${proto}://${host}`,
      lanUrls: lanIps.map((ip) => `http://${ip}:${PORT}`),
      activePeers: peers.size,
      activeHotspots: activeHotspots.size,
    });
  });

  // Shared Custom Hotspot endpoints for two-device connection
  app.get('/api/hotspot', (_req, res) => {
    res.json({ hotspots: getSortedHotspots() });
  });

  app.post('/api/hotspot', (req, res) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const ownerPeerId = String(body.ownerPeerId || 'local-host');
    const peerDevice = peers.get(ownerPeerId)?.device;
    const config = normalizeHotspotConfig(
      body,
      ownerPeerId,
      peerDevice?.name || 'SageSend Host',
      peerDevice?.pairCode || generatePairCode()
    );
    if (!config) {
      res.status(400).json({ error: 'Invalid hotspot SSID or WPA password (minimum 8 characters unless Open).' });
      return;
    }
    activeHotspots.set(config.ownerPeerId, config);
    broadcastHotspots();
    res.json({ ok: true, hotspot: config, hotspots: getSortedHotspots() });
  });

  app.delete('/api/hotspot/:ownerPeerId', (req, res) => {
    const removed = activeHotspots.delete(req.params.ownerPeerId);
    if (removed) {
      broadcastHotspots();
    }
    res.json({ ok: true, removed });
  });

  // Ping endpoint triggered when mobile/system hotspot is enabled outside the app
  app.post('/api/hotspot/ping', (req, res) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const ownerPeerId = String(body.ownerPeerId || 'system-hotspot');
    const peerDevice = peers.get(ownerPeerId)?.device;
    const ping = applyHotspotPing(
      body,
      ownerPeerId,
      String(body.ownerName || peerDevice?.name || 'Phone Hotspot'),
      body.pairCode ? String(body.pairCode) : peerDevice?.pairCode
    );
    res.json({ ok: true, ping, hotspots: getSortedHotspots() });
  });

  // List active HTTP share links
  app.get('/api/links', (_req, res) => {
    const now = Date.now();
    const active = Array.from(transfersByToken.values())
      .filter((t) => t.completed && now < t.expiresAt)
      .sort((a, b) => b.createdAt - a.createdAt)
      .map(sanitizePublicLink);
    res.json({ links: active });
  });

  // Revoke a share link
  app.delete('/api/links/:token', (req, res) => {
    const session = transfersByToken.get(req.params.token);
    if (!session) {
      res.status(404).json({ error: 'Link not found' });
      return;
    }
    cleanupTransferFiles(session);
    transfersByToken.delete(req.params.token);
    transfersById.delete(session.fileId);
    res.json({ ok: true });
  });

  // Initialize chunked transfer
  app.post('/api/transfers/init', (req, res) => {
    const {
      fileName,
      fileSize,
      mimeType,
      totalChunks,
      sha256Expected,
      mode = 'lan-wifi',
      senderPeerId = 'local',
      senderName = 'Local Device',
      targetPeerId,
      pin,
      maxDownloads = 10,
      expiresInMinutes = 60,
      encrypted = false,
      encryptionAlg,
      kdfSalt,
    } = req.body || {};

    if (!fileName || typeof fileSize !== 'number' || !totalChunks || totalChunks < 1) {
      res.status(400).json({ error: 'Invalid transfer metadata' });
      return;
    }

    const fileId = crypto.randomUUID();
    const token = crypto.randomBytes(5).toString('hex');
    const safeName = sanitizeFileName(String(fileName));
    const chunksDir = path.join(VAULT_DIR, `${fileId}_chunks`);
    const filePath = path.join(VAULT_DIR, `${fileId}_${safeName}`);

    fs.mkdirSync(chunksDir, { recursive: true });

    const session: TransferSession = {
      fileId,
      token,
      fileName: String(fileName),
      safeName,
      fileSize,
      mimeType: String(mimeType || 'application/octet-stream'),
      totalChunks: Number(totalChunks),
      receivedChunks: new Set<number>(),
      bytesReceived: 0,
      sha256Expected: sha256Expected ? String(sha256Expected) : undefined,
      mode,
      senderPeerId: String(senderPeerId),
      senderName: String(senderName),
      targetPeerId: targetPeerId ? String(targetPeerId) : undefined,
      pin: pin ? String(pin).trim() : undefined,
      maxDownloads: Number(maxDownloads) || 10,
      downloadCount: 0,
      expiresAt: Date.now() + Math.max(1, Number(expiresInMinutes) || 60) * 60 * 1000,
      createdAt: Date.now(),
      completed: false,
      filePath,
      chunksDir,
      encrypted: Boolean(encrypted),
      encryptionAlg: encryptionAlg ? String(encryptionAlg) : undefined,
      kdfSalt: kdfSalt ? String(kdfSalt) : undefined,
    };

    transfersById.set(fileId, session);
    transfersByToken.set(token, session);

    res.json({
      fileId,
      token,
      downloadPath: `/d/${token}/${encodeURIComponent(safeName)}`,
    });
  });

  // Upload a single binary chunk
  app.put('/api/transfers/:fileId/chunk/:index', async (req, res) => {
    const session = transfersById.get(req.params.fileId);
    if (!session) {
      res.status(404).json({ error: 'Transfer session not found' });
      return;
    }

    const chunkIndex = Number(req.params.index);
    if (!Number.isInteger(chunkIndex) || chunkIndex < 0 || chunkIndex >= session.totalChunks) {
      res.status(400).json({ error: 'Invalid chunk index' });
      return;
    }

    const body = req.body as Buffer;
    if (!Buffer.isBuffer(body)) {
      res.status(400).json({ error: 'Expected binary chunk payload' });
      return;
    }

    const chunkPath = path.join(session.chunksDir, `${String(chunkIndex).padStart(8, '0')}.part`);
    await fs.promises.writeFile(chunkPath, body);

    if (!session.receivedChunks.has(chunkIndex)) {
      session.receivedChunks.add(chunkIndex);
      session.bytesReceived += body.length;
    }

    res.json({
      chunkIndex,
      receivedCount: session.receivedChunks.size,
      totalChunks: session.totalChunks,
      bytesReceived: session.bytesReceived,
    });
  });

  // Complete chunked transfer, assemble file, verify SHA-256
  app.post('/api/transfers/:fileId/complete', async (req, res) => {
    const session = transfersById.get(req.params.fileId);
    if (!session) {
      res.status(404).json({ error: 'Transfer session not found' });
      return;
    }

    if (session.receivedChunks.size < session.totalChunks) {
      res.status(400).json({
        error: `Missing chunks: ${session.receivedChunks.size}/${session.totalChunks}`,
      });
      return;
    }

    try {
      const hash = crypto.createHash('sha256');
      const writeStream = fs.createWriteStream(session.filePath);

      for (let i = 0; i < session.totalChunks; i++) {
        const chunkPath = path.join(session.chunksDir, `${String(i).padStart(8, '0')}.part`);
        const chunkBuf = await fs.promises.readFile(chunkPath);
        hash.update(chunkBuf);
        await new Promise<void>((resolve, reject) => {
          writeStream.write(chunkBuf, (err) => (err ? reject(err) : resolve()));
        });
      }

      await new Promise<void>((resolve, reject) => {
        writeStream.end((err?: Error | null) => (err ? reject(err) : resolve()));
      });

      session.sha256Actual = hash.digest('hex');
      session.completed = true;

      // Remove temporary chunk folder now that assembled file exists
      fs.rmSync(session.chunksDir, { recursive: true, force: true });

      if (session.sha256Expected && session.sha256Expected !== session.sha256Actual) {
        res.status(422).json({ error: 'SHA-256 checksum mismatch' });
        return;
      }

      if (session.targetPeerId) {
        sendToPeer(session.targetPeerId, {
          type: 'transfer:stored',
          transferId: session.fileId,
          fromPeerId: session.senderPeerId,
          fromPeerName: session.senderName,
          fileName: session.fileName,
          fileSize: session.fileSize,
          mimeType: session.mimeType,
          hasPin: Boolean(session.pin),
          maxDownloads: session.maxDownloads,
          encrypted: Boolean(session.encrypted),
          downloadPath: `/d/${session.token}/${encodeURIComponent(session.safeName)}`,
          expiresAt: session.expiresAt,
        });
      }

      res.json({
        ok: true,
        link: sanitizePublicLink(session),
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to assemble transfer' });
    }
  });

  // Create a virtual on-the-fly streaming ZIP bundle link without double-storing files
  app.post('/api/bundles', (req, res) => {
    const {
      fileIds,
      bundleName = 'SageSend-Bundle.zip',
      mode = 'lan-wifi',
      senderPeerId = 'local',
      senderName = 'Local Device',
      targetPeerId,
      pin,
      maxDownloads = 10,
      expiresInMinutes = 60,
    } = req.body || {};

    if (!Array.isArray(fileIds) || fileIds.length === 0) {
      res.status(400).json({ error: 'fileIds array is required' });
      return;
    }

    const validIds: string[] = [];
    let totalBytes = 0;
    for (const id of fileIds) {
      const s = transfersById.get(String(id));
      if (s && s.completed && fs.existsSync(s.filePath)) {
        validIds.push(s.fileId);
        totalBytes += s.fileSize;
      }
    }

    if (validIds.length === 0) {
      res.status(404).json({ error: 'No completed transfer files found for bundle' });
      return;
    }

    const rawName = String(bundleName).endsWith('.zip') ? String(bundleName) : `${bundleName}.zip`;
    const safeName = sanitizeFileName(rawName);
    const fileId = crypto.randomUUID();
    const token = crypto.randomBytes(5).toString('hex');

    const bundleSession: TransferSession = {
      fileId,
      token,
      fileName: rawName,
      safeName,
      fileSize: totalBytes,
      mimeType: 'application/zip',
      totalChunks: validIds.length,
      receivedChunks: new Set<number>(),
      bytesReceived: totalBytes,
      mode,
      senderPeerId: String(senderPeerId),
      senderName: String(senderName),
      targetPeerId: targetPeerId ? String(targetPeerId) : undefined,
      pin: pin ? String(pin).trim() : undefined,
      maxDownloads: Number(maxDownloads) || 10,
      downloadCount: 0,
      expiresAt: Date.now() + Math.max(1, Number(expiresInMinutes) || 60) * 60 * 1000,
      createdAt: Date.now(),
      completed: true,
      filePath: '',
      chunksDir: '',
      isBundle: true,
      bundleFileIds: validIds,
      bundleFileCount: validIds.length,
    };

    transfersById.set(fileId, bundleSession);
    transfersByToken.set(token, bundleSession);

    res.json({
      ok: true,
      link: sanitizePublicLink(bundleSession),
    });
  });

  // Direct local HTTP download endpoint with HTTP Range support, inline preview (?preview=1), PIN gate & streaming ZIP bundles
  app.get(['/d/:token', '/d/:token/:filename'], async (req, res) => {
    const session = transfersByToken.get(req.params.token);
    const fileAvailable =
      session &&
      session.completed &&
      (session.isBundle ? Boolean(session.bundleFileIds?.length) : fs.existsSync(session.filePath));

    if (!session || !fileAvailable) {
      res.status(404).send('Transfer expired or unavailable.');
      return;
    }

    if (Date.now() > session.expiresAt) {
      cleanupTransferFiles(session);
      transfersByToken.delete(session.token);
      res.status(410).send('This HTTP transfer link has expired.');
      return;
    }

    if (session.pin && req.query.pin !== session.pin) {
      const previewParam = req.query.preview === '1' ? '<input type="hidden" name="preview" value="1" />' : '';
      res.status(401).send(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>SageSend — PIN Protected Transfer</title>
  <style>
    body { font-family: system-ui, sans-serif; background: #F7F4ED; color: #111110; display: grid; place-items: center; min-height: 100vh; margin: 0; padding: 24px; }
    .box { max-width: 380px; width: 100%; background: #FAF8F3; border: 1px solid #E2DDD2; border-radius: 16px; padding: 28px; }
    h1 { font-size: 20px; margin: 0 0 8px; }
    p { font-size: 14px; color: #6B675E; margin: 0 0 20px; }
    input { width: 100%; box-sizing: border-box; padding: 12px 14px; border: 1px solid #D5CFC2; border-radius: 10px; font-size: 16px; margin-bottom: 12px; background: #FFF; }
    button { width: 100%; padding: 12px 16px; border: none; border-radius: 10px; background: #0B0B0A; color: #F7F4ED; font-size: 14px; font-weight: 600; cursor: pointer; }
  </style>
</head>
<body>
  <form class="box" method="GET" action="/d/${session.token}/${encodeURIComponent(session.safeName)}">
    <h1>PIN Required</h1>
    <p>Enter the pairing PIN to unlock <strong>${session.safeName}</strong>.</p>
    ${previewParam}
    <input type="password" name="pin" placeholder="Enter PIN" required autofocus />
    <button type="submit">Unlock &amp; Continue</button>
  </form>
</body>
</html>`);
      return;
    }

    res.setHeader('X-Content-Type-Options', 'nosniff');

    // On-the-fly streaming ZIP bundle (no duplicate disk archive)
    if (session.isBundle && session.bundleFileIds) {
      const entries: ZipEntrySource[] = [];
      const seenNames = new Set<string>();
      for (const sourceId of session.bundleFileIds) {
        const src = transfersById.get(sourceId);
        if (!src || !src.completed || !fs.existsSync(src.filePath)) continue;
        let archivePath = src.fileName.replace(/^\/+/, '');
        if (seenNames.has(archivePath)) {
          archivePath = `${src.fileId.slice(0, 6)}_${archivePath}`;
        }
        seenNames.add(archivePath);
        entries.push({ archivePath, filePath: src.filePath });
      }

      if (entries.length === 0) {
        res.status(404).send('Bundle source files have expired.');
        return;
      }

      session.downloadCount += 1;
      res.setHeader('Content-Disposition', `attachment; filename="${session.safeName}"`);
      res.setHeader('Content-Type', 'application/zip');
      await streamFilesAsZip(res, entries);
      if (session.maxDownloads > 0 && session.downloadCount >= session.maxDownloads) {
        transfersByToken.delete(session.token);
        transfersById.delete(session.fileId);
      }
      return;
    }

    const stat = await fs.promises.stat(session.filePath);
    const total = stat.size;
    const range = req.headers.range;
    const isPreview = req.query.preview === '1';
    const disposition = isPreview ? 'inline' : 'attachment';

    res.setHeader('Content-Disposition', `${disposition}; filename="${session.safeName}"`);
    res.setHeader('Content-Type', session.mimeType || 'application/octet-stream');
    res.setHeader('Accept-Ranges', 'bytes');

    if (range) {
      const parts = range.replace(/bytes=/, '').split('-');
      const start = parseInt(parts[0], 10);
      const end = parts[1] ? parseInt(parts[1], 10) : total - 1;
      if (isNaN(start) || isNaN(end) || start >= total || end >= total) {
        res.status(416).setHeader('Content-Range', `bytes */${total}`).end();
        return;
      }
      const chunksize = end - start + 1;
      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
      res.setHeader('Content-Length', chunksize);
      fs.createReadStream(session.filePath, { start, end }).pipe(res);
    } else {
      if (!isPreview) {
        session.downloadCount += 1;
      }
      res.setHeader('Content-Length', total);
      const stream = fs.createReadStream(session.filePath);
      stream.pipe(res);
      stream.on('close', () => {
        if (!isPreview && session.maxDownloads > 0 && session.downloadCount >= session.maxDownloads) {
          cleanupTransferFiles(session);
          transfersByToken.delete(session.token);
          transfersById.delete(session.fileId);
        }
      });
    }
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });
  const discoverySocket = dgram.createSocket({ type: 'udp4', reuseAddr: true });
  const discoveryId = crypto.randomUUID();
  const discoveryAnnouncement = Buffer.from(
    JSON.stringify({
      app: 'sagesend',
      type: 'announce',
      version: 1,
      id: discoveryId,
      name: os.hostname(),
      platform: os.platform(),
      port: PORT,
    })
  );
  let discoveryTimer: NodeJS.Timeout | undefined;
  let discoverySocketBound = false;

  discoverySocket.on('error', (error) => {
    console.error('SageSend LAN discovery is unavailable:', error.message);
    if (discoveryTimer) clearInterval(discoveryTimer);
    discoveryTimer = undefined;
    if (discoverySocketBound) {
      discoverySocketBound = false;
      discoverySocket.close();
    }
  });

  discoverySocket.on('message', (message, remote) => {
    try {
      const request = JSON.parse(message.toString());
      if (
        request.app === 'sagesend' &&
        request.type === 'discover' &&
        request.version === 1
      ) {
        discoverySocket.send(
          discoveryAnnouncement,
          remote.port,
          remote.address,
          (error) => {
            if (error) console.error('SageSend discovery response failed:', error.message);
          }
        );
      }
    } catch {
      // Ignore unrelated multicast traffic.
    }
  });

  discoverySocket.bind(DISCOVERY_PORT, () => {
    discoverySocketBound = true;
    try {
      const interfaceAddresses = getLanInterfaceAddresses();
      let joinedInterfaceCount = 0;
      for (const { address } of interfaceAddresses) {
        try {
          discoverySocket.addMembership(DISCOVERY_GROUP, address);
          joinedInterfaceCount++;
        } catch (error) {
          console.warn(
            `SageSend discovery could not join ${address}:`,
            error instanceof Error ? error.message : String(error)
          );
        }
      }
      if (joinedInterfaceCount === 0) {
        discoverySocket.addMembership(DISCOVERY_GROUP);
      }
      discoverySocket.setMulticastTTL(1);
      const announce = () => {
        const addresses = interfaceAddresses.length
          ? interfaceAddresses
          : [{ name: 'default', address: '' }];
        for (const { address } of addresses) {
          try {
            if (address) discoverySocket.setMulticastInterface(address);
            discoverySocket.send(
              discoveryAnnouncement,
              DISCOVERY_PORT,
              DISCOVERY_GROUP,
              (error) => {
                if (error) {
                  console.error(
                    `SageSend discovery announcement failed on ${address || 'default'}:`,
                    error.message
                  );
                }
              }
            );
          } catch (error) {
            console.error(
              `SageSend discovery could not announce on ${address || 'default'}:`,
              error instanceof Error ? error.message : String(error)
            );
          }
        }
      };
      announce();
      discoveryTimer = setInterval(announce, 3000);
    } catch (error) {
      console.error(
        'SageSend LAN discovery could not join the local network:',
        error instanceof Error ? error.message : String(error)
      );
      discoverySocketBound = false;
      discoverySocket.close();
    }
  });
  server.on('close', () => {
    if (discoveryTimer) clearInterval(discoveryTimer);
    if (discoverySocketBound) {
      discoverySocketBound = false;
      discoverySocket.close();
    }
  });

  wss.on('connection', (socket, req) => {
    let registeredId: string | null = null;
    const clientIp =
      (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() ||
      req.socket.remoteAddress ||
      '127.0.0.1';

    socket.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString());

        if (msg.type === 'peer:register') {
          const requestedCode = String(msg.pairCode || '').replace(/\D/g, '').slice(0, 6);
          const pairCode = requestedCode.length === 6 ? requestedCode : generatePairCode();
          const device: PeerDevice = {
            id: String(msg.id || crypto.randomUUID()),
            name: String(msg.name || 'Unnamed Device').slice(0, 40),
            platform: (msg.platform || 'Web') as PlatformKind,
            transport: (msg.transport || 'lan-wifi') as TransportMode,
            visibility: (msg.visibility || 'everyone') as VisibilityMode,
            pairCode,
            ip: clientIp,
            connectedAt: Date.now(),
            lastSeen: Date.now(),
          };
          registeredId = device.id;
          peers.set(device.id, { device, socket });
          socket.send(JSON.stringify({ type: 'peer:registered', device }));
          socket.send(JSON.stringify({ type: 'hotspot:sync', hotspots: getSortedHotspots() }));
          broadcastPeers();
          return;
        }

        if (msg.type === 'peer:update' && registeredId) {
          const existing = peers.get(registeredId);
          if (existing) {
            const nextCode = String(msg.pairCode || '').replace(/\D/g, '').slice(0, 6);
            existing.device = {
              ...existing.device,
              name: msg.name ? String(msg.name).slice(0, 40) : existing.device.name,
              platform: msg.platform || existing.device.platform,
              transport: msg.transport || existing.device.transport,
              visibility: msg.visibility || existing.device.visibility,
              pairCode: nextCode.length === 6 ? nextCode : existing.device.pairCode,
              lastSeen: Date.now(),
            };
            broadcastPeers();
          }
          return;
        }

        if (msg.type === 'pair:request' && registeredId) {
          const requester = peers.get(registeredId)?.device;
          const targetCode = String(msg.targetPairCode || '').replace(/\D/g, '').slice(0, 6);
          const pairingMode = String(msg.pairingMode || 'qr-code');
          const targetEntry = Array.from(peers.values()).find(
            (p) => p.device.pairCode === targetCode && p.device.id !== registeredId
          );

          if (!requester || !targetEntry) {
            socket.send(
              JSON.stringify({
                type: 'pair:error',
                message: `No active device found with pair code ${targetCode || 'entered'}.`,
              })
            );
            return;
          }

          const now = Date.now();
          for (const [requestId, request] of pendingPairRequests) {
            if (request.expiresAt <= now) pendingPairRequests.delete(requestId);
          }
          const requestId = crypto.randomUUID();
          const linkKey = String(crypto.randomInt(100000, 1000000));

          if (msg.autoPair) {
            addPairedEdge(requester.id, targetEntry.device.id);
            sendToPeer(requester.id, {
              type: 'pair:established',
              peerId: targetEntry.device.id,
              peerName: targetEntry.device.name,
              pairingMode,
              linkKey,
            });
            sendToPeer(targetEntry.device.id, {
              type: 'pair:established',
              peerId: requester.id,
              peerName: requester.name,
              pairingMode,
              linkKey,
            });
            broadcastPeers();
          } else {
            pendingPairRequests.set(requestId, {
              requesterId: requester.id,
              targetPeerId: targetEntry.device.id,
              pairingMode,
              linkKey,
              expiresAt: now + 2 * 60 * 1000,
            });
            sendToPeer(targetEntry.device.id, {
              type: 'pair:incoming',
              requestId,
              fromPeerId: requester.id,
              fromName: requester.name,
              fromPlatform: requester.platform,
              fromPairCode: requester.pairCode,
              pairingMode,
              linkKey,
            });
            socket.send(
              JSON.stringify({
                type: 'pair:pending',
                requestId,
                targetName: targetEntry.device.name,
                pairingMode,
                linkKey,
              })
            );
          }
          return;
        }

        if (msg.type === 'pair:accept' && registeredId && msg.targetPeerId) {
          const requestId = String(msg.requestId || '');
          const pending = pendingPairRequests.get(requestId);
          if (
            !pending ||
            pending.expiresAt <= Date.now() ||
            pending.targetPeerId !== registeredId ||
            pending.requesterId !== String(msg.targetPeerId)
          ) {
            if (pending) pendingPairRequests.delete(requestId);
            socket.send(
              JSON.stringify({
                type: 'pair:error',
                message: 'This pairing request expired or is no longer valid. Request pairing again.',
              })
            );
            return;
          }

          pendingPairRequests.delete(requestId);
          const acceptor = peers.get(registeredId)?.device;
          const requester = peers.get(pending.requesterId)?.device;
          const pairingMode = pending.pairingMode;
          if (acceptor && requester) {
            addPairedEdge(acceptor.id, requester.id);
            sendToPeer(acceptor.id, {
              type: 'pair:established',
              peerId: requester.id,
              peerName: requester.name,
              pairingMode,
              linkKey: pending.linkKey,
            });
            sendToPeer(requester.id, {
              type: 'pair:established',
              peerId: acceptor.id,
              peerName: acceptor.name,
              pairingMode,
              linkKey: pending.linkKey,
            });
            broadcastPeers();
          } else {
            socket.send(
              JSON.stringify({
                type: 'pair:error',
                message: 'The other device disconnected before pairing completed.',
              })
            );
          }
          return;
        }

        if (msg.type === 'pair:decline' && registeredId && msg.targetPeerId) {
          const decliner = peers.get(registeredId)?.device;
          const requestId = String(msg.requestId || '');
          const pending = pendingPairRequests.get(requestId);
          if (
            pending &&
            pending.targetPeerId === registeredId &&
            pending.requesterId === String(msg.targetPeerId)
          ) {
            pendingPairRequests.delete(requestId);
            sendToPeer(pending.requesterId, {
              type: 'pair:error',
              message: `${decliner?.name || 'Target device'} declined the pairing request.`,
            });
          }
          return;
        }

        if (msg.type === 'pair:unpair' && registeredId && msg.targetPeerId) {
          removePairedEdge(registeredId, String(msg.targetPeerId));
          broadcastPeers();
          return;
        }

        if (msg.type === 'hotspot:publish' && registeredId) {
          const ownerDevice = peers.get(registeredId)?.device;
          const config = normalizeHotspotConfig(
            (msg.hotspot || msg) as Record<string, unknown>,
            registeredId,
            ownerDevice?.name || 'SageSend Host',
            ownerDevice?.pairCode || generatePairCode()
          );
          if (config) {
            activeHotspots.set(registeredId, config);
            broadcastHotspots();
          } else {
            socket.send(
              JSON.stringify({
                type: 'hotspot:error',
                message: 'Hotspot requires a valid SSID and at least an 8-character password (unless Open).',
              })
            );
          }
          return;
        }

        if (msg.type === 'hotspot:clear' && registeredId) {
          if (activeHotspots.delete(registeredId)) {
            broadcastHotspots();
          }
          return;
        }

        if (msg.type === 'hotspot:ping' && registeredId) {
          const ownerDevice = peers.get(registeredId)?.device;
          applyHotspotPing(
            msg as Record<string, unknown>,
            registeredId,
            String(msg.ownerName || ownerDevice?.name || 'Phone Hotspot'),
            ownerDevice?.pairCode
          );
          return;
        }

        if (msg.type === 'ping') {
          socket.send(JSON.stringify({ type: 'pong', ts: msg.ts }));
          return;
        }

        if (
          msg.type === 'transfer:offer' ||
          msg.type === 'transfer:accept' ||
          msg.type === 'transfer:decline' ||
          msg.type === 'transfer:ready' ||
          msg.type === 'transfer:progress' ||
          msg.type === 'transfer:cancel' ||
          msg.type === 'clipboard:beam'
        ) {
          if (msg.targetPeerId) {
            sendToPeer(String(msg.targetPeerId), {
              ...msg,
              fromPeerId: registeredId,
              serverTs: Date.now(),
            });
          }
          return;
        }
      } catch {
        // Ignore malformed messages
      }
    });

    socket.on('close', () => {
      if (registeredId) {
        peers.delete(registeredId);
        for (const [requestId, request] of pendingPairRequests) {
          if (
            request.requesterId === registeredId ||
            request.targetPeerId === registeredId
          ) {
            pendingPairRequests.delete(requestId);
            const otherPeerId =
              request.requesterId === registeredId
                ? request.targetPeerId
                : request.requesterId;
            sendToPeer(otherPeerId, {
              type: 'pair:error',
              message: 'Pairing cancelled because the other device disconnected.',
            });
          }
        }
        const linked = pairedEdges.get(registeredId);
        if (linked) {
          for (const other of linked) {
            pairedEdges.get(other)?.delete(registeredId);
          }
          pairedEdges.delete(registeredId);
        }
        if (activeHotspots.delete(registeredId)) {
          broadcastHotspots();
        }
        broadcastPeers();
      }
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      configFile: path.resolve(process.cwd(), 'vite.config.ts'),
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  // Background OS tethering interface watcher: pings peers if local hotspot turns on in System Settings
  let lastSystemHotspotIp: string | null = null;
  setInterval(() => {
    const detected = detectSystemHotspotInterface();
    if (detected && detected.ip !== lastSystemHotspotIp) {
      lastSystemHotspotIp = detected.ip;
      applyHotspotPing(
        {
          active: true,
          ssid: `${os.hostname()}-Hotspot`,
          hostIp: `${detected.ip}:${detected.defaultPort}`,
          interfaceName: detected.interfaceName,
          source: 'system-settings',
        },
        'system-hotspot',
        os.hostname()
      );
    } else if (!detected && lastSystemHotspotIp) {
      const prevIp = lastSystemHotspotIp;
      lastSystemHotspotIp = null;
      applyHotspotPing(
        {
          active: false,
          ssid: `${os.hostname()}-Hotspot`,
          hostIp: prevIp,
          source: 'system-settings',
        },
        'system-hotspot',
        os.hostname()
      );
    }
  }, 3000);

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`SageSend engine listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();

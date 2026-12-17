enum TransportMode {
  lanWifi('Private LAN', 'QUIC + Direct TCP · 8 MB chunks', 8 * 1024 * 1024,
      'lan-wifi'),
  wifiHttp('Wi-Fi HTTP URL', 'HTTP/1.1 Range · 4 MB chunks', 4 * 1024 * 1024,
      'wifi-http'),
  bluetooth('Bluetooth Mode', 'BLE GATT + Wi-Fi Handoff · 512 KB', 512 * 1024,
      'bluetooth'),
  hybrid('Hybrid Bond', 'Parallel LAN + HTTP · 12 MB chunks', 12 * 1024 * 1024,
      'hybrid');

  const TransportMode(this.label, this.protocol, this.chunkBytes, this.wireId);
  final String label;
  final String protocol;
  final int chunkBytes;
  final String wireId;

  static TransportMode fromWire(String? value) {
    return TransportMode.values.firstWhere(
      (m) => m.wireId == value || m.name == value,
      orElse: () => TransportMode.lanWifi,
    );
  }
}

enum VisibilityMode { everyone, contacts, hidden }

enum PairingMode {
  qrCode('QR & Code', 'qr-code'),
  bluetooth('Bluetooth', 'bluetooth'),
  hotspotLan('Hotspot LAN', 'hotspot-lan');

  const PairingMode(this.label, this.wireId);
  final String label;
  final String wireId;

  static PairingMode fromWire(String? value) {
    return PairingMode.values.firstWhere(
      (m) => m.wireId == value || m.name == value,
      orElse: () => PairingMode.qrCode,
    );
  }
}

class PeerDevice {
  const PeerDevice({
    required this.id,
    required this.name,
    required this.platform,
    required this.ip,
    required this.transport,
    required this.pairCode,
    this.isPaired = false,
  });

  final String id;
  final String name;
  final String platform;
  final String ip;
  final TransportMode transport;
  final String pairCode;
  final bool isPaired;

  factory PeerDevice.fromJson(Map<String, dynamic> json) {
    return PeerDevice(
      id: json['id'] as String? ?? '',
      name: json['name'] as String? ?? 'Unnamed Device',
      platform: json['platform'] as String? ?? 'Web',
      ip: json['ip'] as String? ?? '',
      transport: TransportMode.fromWire(json['transport'] as String?),
      pairCode: json['pairCode'] as String? ?? '000000',
      isPaired: json['isPaired'] as bool? ?? false,
    );
  }
}

class IncomingPairRequest {
  const IncomingPairRequest({
    required this.requestId,
    required this.fromPeerId,
    required this.fromName,
    required this.fromPlatform,
    required this.fromPairCode,
    this.pairingMode = PairingMode.qrCode,
    this.linkKey = '',
  });

  final String requestId;
  final String fromPeerId;
  final String fromName;
  final String fromPlatform;
  final String fromPairCode;
  final PairingMode pairingMode;
  final String linkKey;
}

class TransferTask {
  const TransferTask({
    required this.id,
    required this.fileName,
    required this.totalBytes,
    required this.transferredBytes,
    required this.speedMbps,
    required this.status,
    required this.mode,
    this.peerId,
    this.peerName = 'Local HTTP Vault',
    this.encrypted = false,
    this.isBundle = false,
    this.httpUrl,
    this.sha256,
  });

  final String id;
  final String fileName;
  final int totalBytes;
  final int transferredBytes;
  final double speedMbps;
  final String status; // uploading | paused | completed | error
  final TransportMode mode;
  final String? peerId;
  final String peerName;
  final bool encrypted;
  final bool isBundle;
  final String? httpUrl;
  final String? sha256;

  double get progress =>
      totalBytes == 0 ? 0 : (transferredBytes / totalBytes).clamp(0.0, 1.0);
}

class ShareLinkItem {
  const ShareLinkItem({
    required this.token,
    required this.fileName,
    required this.fileSize,
    required this.url,
    required this.hasPin,
    required this.downloads,
    required this.maxDownloads,
    this.encrypted = false,
    this.isBundle = false,
  });

  final String token;
  final String fileName;
  final int fileSize;
  final String url;
  final bool hasPin;
  final int downloads;
  final int maxDownloads;
  final bool encrypted;
  final bool isBundle;
}

class TransferHistoryEntry {
  const TransferHistoryEntry({
    required this.id,
    required this.fileName,
    required this.fileSize,
    required this.direction,
    required this.peerName,
    required this.mode,
    required this.completedAt,
    this.sha256,
    this.httpUrl,
    this.encrypted = false,
    this.isBundle = false,
  });

  final String id;
  final String fileName;
  final int fileSize;
  final String direction; // send | receive
  final String peerName;
  final TransportMode mode;
  final DateTime completedAt;
  final String? sha256;
  final String? httpUrl;
  final bool encrypted;
  final bool isBundle;
}

class ClipboardSnippet {
  const ClipboardSnippet({
    required this.id,
    required this.peerName,
    required this.text,
    required this.incoming,
    required this.timestamp,
  });

  final String id;
  final String peerName;
  final String text;
  final bool incoming;
  final DateTime timestamp;
}

enum HotspotSecurity {
  wpa('WPA2', 'WPA'),
  wpa3('WPA3', 'WPA3'),
  nopass('Open', 'nopass');

  const HotspotSecurity(this.label, this.wireId);
  final String label;
  final String wireId;

  static HotspotSecurity fromWire(String? value) {
    return HotspotSecurity.values.firstWhere(
      (s) => s.wireId == value || s.name == value,
      orElse: () => HotspotSecurity.wpa,
    );
  }
}

enum HotspotBand {
  band5('5 GHz', '5GHz'),
  band24('2.4 GHz', '2.4GHz');

  const HotspotBand(this.label, this.wireId);
  final String label;
  final String wireId;

  static HotspotBand fromWire(String? value) {
    return HotspotBand.values.firstWhere(
      (b) => b.wireId == value || b.name == value,
      orElse: () => HotspotBand.band5,
    );
  }
}

class CustomHotspotConfig {
  const CustomHotspotConfig({
    this.ownerPeerId,
    this.ownerName,
    this.pairCode,
    required this.ssid,
    required this.password,
    this.security = HotspotSecurity.wpa,
    this.hidden = false,
    this.band = HotspotBand.band5,
    this.hostIp = '192.168.43.1:2001',
    this.sendingProfile = TransportMode.lanWifi,
    this.phoneHotspotActive = false,
  });

  final String? ownerPeerId;
  final String? ownerName;
  final String? pairCode;
  final String ssid;
  final String password;
  final HotspotSecurity security;
  final bool hidden;
  final HotspotBand band;
  final String hostIp;
  final TransportMode sendingProfile;
  final bool phoneHotspotActive;

  static String _escapeWifi(String input) =>
      input.replaceAllMapped(RegExp(r'([\\;,:"])'), (m) => '\\${m[1]}');

  String get wifiQrPayload {
    final safeSsid =
        _escapeWifi(ssid.trim().isEmpty ? 'SageSend-Direct' : ssid.trim());
    final hiddenFlag = hidden ? 'H:true;' : '';
    if (security == HotspotSecurity.nopass) {
      return 'WIFI:T:nopass;S:$safeSsid;$hiddenFlag;';
    }
    final sec = security == HotspotSecurity.wpa3 ? 'SAE' : 'WPA';
    return 'WIFI:T:$sec;S:$safeSsid;P:${_escapeWifi(password)};$hiddenFlag;';
  }

  Map<String, dynamic> toJson() => {
        if (ownerPeerId != null) 'ownerPeerId': ownerPeerId,
        if (ownerName != null) 'ownerName': ownerName,
        if (pairCode != null) 'pairCode': pairCode,
        'ssid': ssid,
        'password': security == HotspotSecurity.nopass ? '' : password,
        'security': security.wireId,
        'hidden': hidden,
        'band': band.wireId,
        'hostIp': hostIp,
        'sendingProfile': sendingProfile.wireId,
        'phoneHotspotActive': phoneHotspotActive,
      };

  factory CustomHotspotConfig.fromJson(Map<String, dynamic> json) {
    return CustomHotspotConfig(
      ownerPeerId: json['ownerPeerId'] as String?,
      ownerName: json['ownerName'] as String?,
      pairCode: json['pairCode'] as String?,
      ssid: json['ssid'] as String? ?? 'SageSend-Direct',
      password: json['password'] as String? ?? '',
      security: HotspotSecurity.fromWire(json['security'] as String?),
      hidden: json['hidden'] as bool? ?? false,
      band: HotspotBand.fromWire(json['band'] as String?),
      hostIp: json['hostIp'] as String? ?? '192.168.43.1:2001',
      sendingProfile: TransportMode.fromWire(json['sendingProfile'] as String?),
      phoneHotspotActive: json['phoneHotspotActive'] as bool? ?? false,
    );
  }
}

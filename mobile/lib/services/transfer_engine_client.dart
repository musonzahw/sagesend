import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'package:http/http.dart' as http;
import 'package:web_socket_channel/web_socket_channel.dart';
import '../models/transfer_models.dart';

/// Bridges Flutter UI to the SageSend WebSocket/HTTP coordinator (`backend/node`),
/// Rust Core (`backend/rust` via `flutter_rust_bridge`), and Laravel API (`backend/laravel`).
class TransferEngineClient {
  TransferEngineClient({
    this.coordinatorBaseUrl = 'http://127.0.0.1:3000',
    this.laravelBaseUrl = 'http://127.0.0.1:8000/api/v1',
  });

  String coordinatorBaseUrl;
  final String laravelBaseUrl;
  WebSocketChannel? _channel;

  String get coordinatorHostAddress {
    final uri = Uri.parse(coordinatorBaseUrl);
    final port = uri.hasPort ? ':${uri.port}' : '';
    return '${uri.host}$port';
  }

  String? get nonLoopbackCoordinatorHostAddress {
    return isLoopbackUrl(coordinatorBaseUrl) ? null : coordinatorHostAddress;
  }

  void updateCoordinatorUrl(String url) {
    var trimmed = url.trim().replaceAll(RegExp(r'/+$'), '');
    if (trimmed.isEmpty) return;
    if (!trimmed.startsWith('http://') && !trimmed.startsWith('https://')) {
      trimmed = 'http://$trimmed';
    }
    final parsed = Uri.tryParse(trimmed);
    if (parsed != null && parsed.hasAuthority && !parsed.hasPort) {
      trimmed = parsed.replace(port: 3000).toString();
    }
    coordinatorBaseUrl = trimmed;
  }

  static bool isLoopbackUrl(String url) {
    final uri = Uri.tryParse(url.contains('://') ? url : 'http://$url');
    if (uri == null) return false;
    final address = InternetAddress.tryParse(uri.host);
    return uri.host.toLowerCase() == 'localhost' ||
        (address?.isLoopback ?? false);
  }

  Future<String?> findReachableCoordinator(
    Iterable<String> urls, {
    bool allowLoopback = true,
  }) async {
    for (final url in urls) {
      try {
        final uri = Uri.parse(url);
        final isLoopback = isLoopbackUrl(url);
        if (!uri.hasAuthority ||
            (uri.scheme != 'http' && uri.scheme != 'https') ||
            (isLoopback && !allowLoopback)) {
          continue;
        }
        final response = await http
            .get(uri.resolve('/api/network-info'))
            .timeout(const Duration(seconds: 2));
        if (response.statusCode != 200) continue;
        final payload = jsonDecode(response.body);
        if (payload is Map<String, dynamic> &&
            payload['port'] is int &&
            payload['lanUrls'] is List) {
          return url;
        }
      } on Exception {
        continue;
      }
    }
    return null;
  }

  Stream<Map<String, dynamic>> connectSignaling({
    required String deviceId,
    required String deviceName,
    required String platform,
    required String pairCode,
    required TransportMode transport,
    required VisibilityMode visibility,
  }) async* {
    final wsUrl = coordinatorBaseUrl.replaceFirst(RegExp(r'^http'), 'ws');
    await _channel?.sink.close();
    final channel = WebSocketChannel.connect(Uri.parse('$wsUrl/ws'));
    _channel = channel;

    try {
      await channel.ready;
      channel.sink.add(jsonEncode({
        'type': 'peer:register',
        'id': deviceId,
        'name': deviceName,
        'platform': platform,
        'pairCode': pairCode,
        'transport': transport.wireId,
        'visibility': visibility.name,
      }));

      await for (final raw in channel.stream) {
        try {
          final text = raw is String ? raw : utf8.decode(raw as List<int>);
          final decoded = jsonDecode(text);
          if (decoded is Map<String, dynamic>) {
            yield decoded;
          }
        } catch (_) {
          // Ignore malformed signaling frames
        }
      }
    } catch (error) {
      yield {
        'type': 'connection:error',
        'message': error.toString(),
      };
    }
  }

  void updatePresence({
    required String name,
    required TransportMode transport,
    required VisibilityMode visibility,
    String? pairCode,
  }) {
    _channel?.sink.add(jsonEncode({
      'type': 'peer:update',
      'name': name,
      'transport': transport.wireId,
      'visibility': visibility.name,
      if (pairCode != null) 'pairCode': pairCode,
    }));
  }

  void requestPairCode(
    String targetPairCode, {
    PairingMode pairingMode = PairingMode.qrCode,
    bool autoPair = false,
  }) {
    _channel?.sink.add(jsonEncode({
      'type': 'pair:request',
      'targetPairCode': targetPairCode,
      'pairingMode': pairingMode.wireId,
      'autoPair': autoPair,
    }));
  }

  void acceptPair(
    String requestId,
    String targetPeerId, {
    PairingMode pairingMode = PairingMode.qrCode,
  }) {
    _channel?.sink.add(jsonEncode({
      'type': 'pair:accept',
      'requestId': requestId,
      'targetPeerId': targetPeerId,
      'pairingMode': pairingMode.wireId,
    }));
  }

  void declinePair(String requestId, String targetPeerId) {
    _channel?.sink.add(jsonEncode({
      'type': 'pair:decline',
      'requestId': requestId,
      'targetPeerId': targetPeerId,
    }));
  }

  void unpairPeer(String targetPeerId) {
    _channel?.sink.add(jsonEncode({
      'type': 'pair:unpair',
      'targetPeerId': targetPeerId,
    }));
  }

  Future<void> publishHotspot(
    CustomHotspotConfig config, {
    bool allowLoopback = true,
  }) async {
    _requireCoordinatorAddress(allowLoopback: allowLoopback);
    final response = await http
        .post(
          Uri.parse('$coordinatorBaseUrl/api/hotspot'),
          headers: {'Content-Type': 'application/json'},
          body: jsonEncode(config.toJson()),
        )
        .timeout(const Duration(seconds: 5));
    if (response.statusCode < 200 || response.statusCode >= 300) {
      throw StateError(
        'Could not publish hotspot profile (HTTP ${response.statusCode}): '
        '${response.body}',
      );
    }
  }

  Future<void> clearHotspot(
    String ownerPeerId, {
    bool allowLoopback = true,
  }) async {
    _requireCoordinatorAddress(allowLoopback: allowLoopback);
    final response = await http
        .delete(Uri.parse('$coordinatorBaseUrl/api/hotspot/$ownerPeerId'))
        .timeout(const Duration(seconds: 5));
    if (response.statusCode < 200 || response.statusCode >= 300) {
      throw StateError(
        'Could not remove hotspot profile (HTTP ${response.statusCode}).',
      );
    }
  }

  void _requireCoordinatorAddress({required bool allowLoopback}) {
    if (!allowLoopback && isLoopbackUrl(coordinatorBaseUrl)) {
      throw StateError(
        'The SageSend coordinator is not connected. Join the desktop to your '
        'phone hotspot and wait for SageSend to connect before sharing a Wi-Fi profile.',
      );
    }
  }

  Future<List<CustomHotspotConfig>> fetchHotspots() async {
    try {
      final res = await http.get(Uri.parse('$coordinatorBaseUrl/api/hotspot'));
      if (res.statusCode >= 300) return [];
      final data = jsonDecode(res.body) as Map<String, dynamic>;
      final list = data['hotspots'] as List? ?? [];
      return list
          .map((item) =>
              CustomHotspotConfig.fromJson(item as Map<String, dynamic>))
          .toList();
    } catch (_) {
      return [];
    }
  }

  Future<void> pingHotspot({
    required bool active,
    required String ssid,
    required String hostIp,
    String? ownerPeerId,
    String? ownerName,
    String? interfaceName,
    String source = 'system-settings',
  }) async {
    final payload = {
      'active': active,
      'ssid': ssid,
      'hostIp': hostIp,
      if (ownerPeerId != null) 'ownerPeerId': ownerPeerId,
      if (ownerName != null) 'ownerName': ownerName,
      if (interfaceName != null) 'interfaceName': interfaceName,
      'source': source,
    };
    if (_channel != null) {
      _channel!.sink.add(jsonEncode({'type': 'hotspot:ping', ...payload}));
    }
    try {
      await http.post(
        Uri.parse('$coordinatorBaseUrl/api/hotspot/ping'),
        headers: {'Content-Type': 'application/json'},
        body: jsonEncode(payload),
      );
    } catch (_) {
      // Ignore offline errors
    }
  }

  void dispose() {
    _channel?.sink.close();
  }

  /// Streams a large file from disk in fixed chunks (`mode.chunkBytes`) without loading
  /// the entire file into RAM, yielding live `TransferTask` progress updates.
  Stream<TransferTask> streamLargeFile({
    required File file,
    required TransportMode mode,
    String senderPeerId = 'local',
    String senderName = 'Local Device',
    String? targetPeerId,
    String targetPeerName = 'Local HTTP Vault',
    String? pin,
    int maxDownloads = 10,
    int expiresInMinutes = 60,
    bool encrypted = false,
  }) async* {
    final fileSize = await file.length();
    final fileName = file.uri.pathSegments.last;
    final chunkBytes = mode.chunkBytes;
    final totalChunks = (fileSize / chunkBytes).ceil().clamp(1, 1 << 30);

    final initRes = await http.post(
      Uri.parse('$coordinatorBaseUrl/api/transfers/init'),
      headers: {'Content-Type': 'application/json'},
      body: jsonEncode({
        'fileName': fileName,
        'fileSize': fileSize,
        'totalChunks': totalChunks,
        'mode': mode.wireId,
        'senderPeerId': senderPeerId,
        'senderName': senderName,
        'targetPeerId': targetPeerId,
        'pin': pin,
        'maxDownloads': maxDownloads,
        'expiresInMinutes': expiresInMinutes,
        'encrypted': encrypted,
        if (encrypted) 'encryptionAlg': 'AES-256-GCM',
      }),
    );

    if (initRes.statusCode >= 300) {
      throw Exception('Failed to initialize chunked transfer: ${initRes.body}');
    }

    final initData = jsonDecode(initRes.body) as Map<String, dynamic>;
    final fileId = initData['fileId'] as String;
    final raf = await file.open();
    final sw = Stopwatch()..start();
    var sentBytes = 0;

    try {
      for (var index = 0; index < totalChunks; index++) {
        final chunk = await raf.read(chunkBytes);
        final res = await http.put(
          Uri.parse('$coordinatorBaseUrl/api/transfers/$fileId/chunk/$index'),
          headers: {'Content-Type': 'application/octet-stream'},
          body: chunk,
        );
        if (res.statusCode >= 300) {
          throw Exception('Chunk $index upload failed');
        }

        sentBytes += chunk.length;
        final elapsedSec = (sw.elapsedMilliseconds / 1000).clamp(0.05, 1e9);
        final speedMbps = (sentBytes / (1024 * 1024)) / elapsedSec;

        yield TransferTask(
          id: fileId,
          fileName: fileName,
          totalBytes: fileSize,
          transferredBytes: sentBytes,
          speedMbps: speedMbps,
          status: 'uploading',
          mode: mode,
          peerId: targetPeerId,
          peerName: targetPeerName,
          encrypted: encrypted,
        );
      }

      final doneRes = await http.post(
        Uri.parse('$coordinatorBaseUrl/api/transfers/$fileId/complete'),
      );
      final doneData = jsonDecode(doneRes.body) as Map<String, dynamic>;
      final link = doneData['link'] as Map<String, dynamic>;

      yield TransferTask(
        id: fileId,
        fileName: fileName,
        totalBytes: fileSize,
        transferredBytes: fileSize,
        speedMbps: (fileSize / (1024 * 1024)) /
            (sw.elapsedMilliseconds / 1000).clamp(0.05, 1e9),
        status: 'completed',
        mode: mode,
        peerId: targetPeerId,
        peerName: targetPeerName,
        encrypted: encrypted,
        httpUrl: '$coordinatorBaseUrl${link['downloadPath']}',
        sha256: link['sha256Actual'] as String?,
      );
    } finally {
      await raf.close();
    }
  }

  /// Registers an on-the-fly streaming ZIP bundle link from completed file IDs without double storage.
  Future<ShareLinkItem?> createZipBundle({
    required List<String> fileIds,
    required String bundleName,
  }) async {
    if (fileIds.isEmpty) return null;
    final res = await http.post(
      Uri.parse('$coordinatorBaseUrl/api/bundles'),
      headers: {'Content-Type': 'application/json'},
      body: jsonEncode({
        'fileIds': fileIds,
        'bundleName': bundleName,
      }),
    );
    if (res.statusCode >= 300) return null;
    final data = jsonDecode(res.body) as Map<String, dynamic>;
    final link = data['link'] as Map<String, dynamic>;
    return ShareLinkItem(
      token: link['token'] as String? ?? '',
      fileName: link['fileName'] as String? ?? bundleName,
      fileSize: link['fileSize'] as int? ?? 0,
      url: '$coordinatorBaseUrl${link['downloadPath']}',
      hasPin: link['hasPin'] as bool? ?? false,
      downloads: link['downloadCount'] as int? ?? 0,
      maxDownloads: link['maxDownloads'] as int? ?? 10,
      isBundle: true,
    );
  }
}

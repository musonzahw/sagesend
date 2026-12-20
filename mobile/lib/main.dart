import 'dart:collection';
import 'dart:async';
import 'dart:io';
import 'dart:math';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'models/transfer_models.dart';
import 'screens/clipboard_beam_screen.dart';
import 'screens/history_screen.dart';
import 'screens/http_links_screen.dart';
import 'screens/radar_home_screen.dart';
import 'services/file_save_service.dart';
import 'services/mobile_hotspot_service.dart';
import 'services/nearby_device_discovery.dart';
import 'services/pairing_qr.dart';
import 'services/transfer_engine_client.dart';
import 'theme/sagesend_theme.dart';
import 'widgets/custom_hotspot_sheet.dart';
import 'widgets/pair_device_sheet.dart';

void main() {
  runApp(const SageSendApp());
}

class SageSendApp extends StatefulWidget {
  const SageSendApp({super.key});

  @override
  State<SageSendApp> createState() => _SageSendAppState();
}

class _SageSendAppState extends State<SageSendApp> {
  static const _nativeChannel = MethodChannel('com.sagesend/hotspot');
  final _scaffoldMessengerKey = GlobalKey<ScaffoldMessengerState>();
  ThemeMode _themeMode = ThemeMode.light;
  int _selectedIndex = 0;
  bool _chimeEnabled = true;
  final _client = TransferEngineClient();
  final _discovery = NearbyDeviceDiscovery();
  final _hotspotSendController =
      StreamController<HotspotSendCommand>.broadcast();
  StreamSubscription<Map<String, dynamic>>? _wsSub;
  StreamSubscription<HotspotSystemStatus>? _systemHotspotSub;
  StreamSubscription<List<NearbyCoordinator>>? _discoverySub;
  ({String ssid, String? hostIp, String ownerName})? _hotspotPingNotice;

  late final String _deviceId;
  late final String _deviceName;
  late final String _platform;
  late String _pairCode;

  VisibilityMode _visibility = VisibilityMode.everyone;
  TransportMode _transport = TransportMode.lanWifi;
  List<String> _selectedTargetIds = ['http-vault'];

  List<PeerDevice> _peers = [];
  List<NearbyCoordinator> _nearbyCoordinators = [];
  List<CustomHotspotConfig> _sharedHotspots = [];
  String? _discoveryError;
  bool _coordinatorConnected = false;
  bool _coordinatorDiscoveryProbeActive = false;
  DateTime? _lastCoordinatorDiscoveryProbe;
  String? _discoveredCoordinatorUrl;
  String? _savedCoordinatorUrl;
  ({String text, bool isError})? _pairFeedback;
  String? _pendingPairCode;
  PairingMode _pendingPairingMode = PairingMode.qrCode;
  String? _pendingSendPeerId;
  late CustomHotspotConfig _myHotspot;
  final List<TransferTask> _tasks = [];
  final List<ShareLinkItem> _links = [];
  final List<TransferHistoryEntry> _history = [];
  final List<ClipboardSnippet> _snippets = [];
  final Queue<
      ({
        String url,
        String fileName,
        String sender,
        int fileSize,
        bool hasPin,
        bool encrypted,
      })> _incomingSaveQueue = Queue();
  bool _isPromptingToSave = false;

  String _generatePairKey() {
    final rng = Random.secure();
    return '${100000 + rng.nextInt(900000)}';
  }

  @override
  void initState() {
    super.initState();
    if (!kIsWeb && Platform.isAndroid) {
      _nativeChannel.setMethodCallHandler((call) async {
        if (call.method == 'deepLink' && call.arguments is String) {
          await _handleScannedPairQr(call.arguments as String);
        }
      });
      unawaited(_loadInitialPairLink());
    }
    final rng = Random.secure();
    _deviceId =
        'ss-${DateTime.now().microsecondsSinceEpoch}-${rng.nextInt(999)}';
    _platform = _detectPlatform();
    _deviceName = '$_platform-${100 + rng.nextInt(899)}';
    _pairCode = _generatePairKey();
    _myHotspot = CustomHotspotConfig(
      ownerPeerId: _deviceId,
      ownerName: _deviceName,
      pairCode: _pairCode,
      ssid: '',
      password: '',
      hostIp: _hotspotCoordinatorHostAddress ?? '',
    );
    _discoverySub = _discovery.devices.listen(
      _handleNearbyCoordinators,
      onError: (Object error) {
        if (mounted) {
          setState(
              () => _discoveryError = 'Automatic discovery is unavailable.');
        }
      },
    );
    _startNearbyDiscovery();
    _initializeCoordinator();
    _systemHotspotSub = MobileHotspotService.watchSystemHotspot(
      fallbackSsid: _myHotspot.ssid,
    ).listen((status) {
      if (!mounted) return;
      final resolvedSsid = status.ssid ?? _myHotspot.ssid;
      final coordinatorHost = _hotspotCoordinatorHostAddress;
      setState(() {
        _myHotspot = CustomHotspotConfig(
          ownerPeerId: _deviceId,
          ownerName: _deviceName,
          pairCode: _pairCode,
          ssid: resolvedSsid,
          password: _myHotspot.password,
          security: _myHotspot.security,
          hidden: _myHotspot.hidden,
          band: _myHotspot.band,
          hostIp: coordinatorHost ?? '',
          sendingProfile: _myHotspot.sendingProfile,
          phoneHotspotActive: status.active,
        );
        _hotspotPingNotice = status.active
            ? (ssid: resolvedSsid, hostIp: status.ip, ownerName: _deviceName)
            : null;
      });
      if (_chimeEnabled && status.active) {
        HapticFeedback.mediumImpact();
      }
      if (coordinatorHost != null) {
        unawaited(
          _client.pingHotspot(
            active: status.active,
            ssid: resolvedSsid,
            hostIp: coordinatorHost,
            ownerPeerId: _deviceId,
            ownerName: _deviceName,
            interfaceName: status.interfaceName,
            source: 'system-settings',
          ),
        );
      }
    });
  }

  Future<void> _loadInitialPairLink() async {
    final link =
        await _nativeChannel.invokeMethod<String>('getInitialDeepLink');
    if (link != null && mounted) await _handleScannedPairQr(link);
  }

  Future<void> _startNearbyDiscovery() async {
    try {
      await _discovery.start();
    } on SocketException {
      if (mounted) {
        setState(() => _discoveryError = 'Automatic discovery is unavailable.');
      }
    } on UnsupportedError {
      if (mounted) {
        setState(() => _discoveryError =
            'Automatic discovery is unavailable on this device.');
      }
    }
  }

  void _handleNearbyCoordinators(List<NearbyCoordinator> devices) {
    if (!mounted) return;
    setState(() => _nearbyCoordinators = devices);
    if (devices.isEmpty || _coordinatorConnected) return;

    final now = DateTime.now();
    if (_coordinatorDiscoveryProbeActive ||
        (_lastCoordinatorDiscoveryProbe != null &&
            now.difference(_lastCoordinatorDiscoveryProbe!) <
                const Duration(seconds: 5))) {
      return;
    }

    _lastCoordinatorDiscoveryProbe = now;
    unawaited(_connectToDiscoveredCoordinator(devices));
  }

  Future<void> _connectToDiscoveredCoordinator(
    List<NearbyCoordinator> devices,
  ) async {
    if (_coordinatorDiscoveryProbeActive) return;
    _coordinatorDiscoveryProbeActive = true;
    try {
      final candidates = <String>{
        ...devices.map((device) => device.baseUrl),
        if (_savedCoordinatorUrl != null) _savedCoordinatorUrl!,
        _client.coordinatorBaseUrl,
      };
      final reachableUrl = await _client.findReachableCoordinator(
        candidates,
        allowLoopback: !_requiresRemoteCoordinator,
      );
      if (!mounted) return;
      if (reachableUrl == null) {
        setState(() {
          _pairFeedback = (
            text: devices.isEmpty
                ? 'No desktop found yet. Connect the PC to this phone hotspot and keep the SageSend desktop service running.'
                : 'Found ${devices.first.name}, but its SageSend service did not respond. Check the Wi-Fi and desktop firewall.',
            isError: false,
          );
        });
        return;
      }
      _discoveredCoordinatorUrl = reachableUrl;

      if (_sameCoordinator(reachableUrl, _client.coordinatorBaseUrl)) {
        if (!_coordinatorConnected) _connectSignaling();
        return;
      }

      NearbyCoordinator? coordinator;
      for (final device in devices) {
        if (_sameCoordinator(device.baseUrl, reachableUrl)) {
          coordinator = device;
          break;
        }
      }
      setState(() {
        _pairFeedback = (
          text:
              'Found ${coordinator?.name ?? Uri.parse(reachableUrl).host}. Connecting to SageSend…',
          isError: false,
        );
      });
      _updateCoordinatorUrl(reachableUrl);
    } catch (error) {
      if (mounted) {
        setState(() {
          _pairFeedback = (
            text: 'Could not connect to nearby SageSend desktop: $error',
            isError: true,
          );
        });
      }
    } finally {
      _coordinatorDiscoveryProbeActive = false;
    }
  }

  Future<void> _initializeCoordinator() async {
    final preferences = await SharedPreferences.getInstance();
    final savedUrl = preferences.getString('sagesend_coordinator_url');
    if (savedUrl != null &&
        savedUrl.trim().isNotEmpty &&
        _discoveredCoordinatorUrl == null &&
        (!_requiresRemoteCoordinator || !_isLoopbackUrl(savedUrl))) {
      _savedCoordinatorUrl = savedUrl;
      if (!_requiresRemoteCoordinator) {
        _client.updateCoordinatorUrl(savedUrl);
      }
      _myHotspot = CustomHotspotConfig(
        ownerPeerId: _deviceId,
        ownerName: _deviceName,
        pairCode: _pairCode,
        ssid: _myHotspot.ssid,
        password: _myHotspot.password,
        security: _myHotspot.security,
        hidden: _myHotspot.hidden,
        band: _myHotspot.band,
        hostIp: _hotspotCoordinatorHostAddress ?? '',
        sendingProfile: _myHotspot.sendingProfile,
        phoneHotspotActive: _myHotspot.phoneHotspotActive,
      );
    }

    if (_requiresRemoteCoordinator) {
      if (mounted) {
        setState(() {
          _pairFeedback = (
            text: 'Searching for the SageSend desktop on this Wi-Fi…',
            isError: false,
          );
        });
      }
      unawaited(_connectToDiscoveredCoordinator(_nearbyCoordinators));
      return;
    }

    _connectSignaling();
    final hotspots = await _client.fetchHotspots();
    if (mounted && hotspots.isNotEmpty) {
      setState(() => _sharedHotspots = hotspots);
    }
  }

  bool get _requiresRemoteCoordinator => !kIsWeb && Platform.isAndroid;

  String? get _hotspotCoordinatorHostAddress {
    if (_requiresRemoteCoordinator) {
      if (!_coordinatorConnected) return null;
      return _client.nonLoopbackCoordinatorHostAddress;
    }
    return _client.coordinatorHostAddress;
  }

  bool _isLoopbackUrl(String value) {
    return TransferEngineClient.isLoopbackUrl(value);
  }

  String _detectPlatform() {
    if (kIsWeb) return 'Web';
    if (Platform.isWindows) return 'Windows';
    if (Platform.isMacOS) return 'macOS';
    if (Platform.isLinux) return 'Linux';
    if (Platform.isIOS) return 'iOS';
    if (Platform.isAndroid) return 'Android';
    return 'Web';
  }

  void _connectSignaling() {
    if (_requiresRemoteCoordinator &&
        _isLoopbackUrl(_client.coordinatorBaseUrl)) {
      if (mounted) {
        setState(() {
          _coordinatorConnected = false;
          _pairFeedback = (
            text:
                'Waiting for a reachable SageSend desktop. This phone cannot connect to its own 127.0.0.1 address.',
            isError: false,
          );
        });
      }
      return;
    }

    _wsSub?.cancel();
    if (_coordinatorConnected && mounted) {
      setState(() => _coordinatorConnected = false);
    } else {
      _coordinatorConnected = false;
    }
    _wsSub = _client
        .connectSignaling(
      deviceId: _deviceId,
      deviceName: _deviceName,
      platform: _platform,
      pairCode: _pairCode,
      transport: _transport,
      visibility: _visibility,
    )
        .listen((msg) {
      final type = msg['type'] as String?;
      if (type == 'peer:registered') {
        setState(() {
          _coordinatorConnected = true;
          final coordinatorHost = _hotspotCoordinatorHostAddress;
          if (coordinatorHost != null) {
            _myHotspot = CustomHotspotConfig(
              ownerPeerId: _deviceId,
              ownerName: _deviceName,
              pairCode: _pairCode,
              ssid: _myHotspot.ssid,
              password: _myHotspot.password,
              security: _myHotspot.security,
              hidden: _myHotspot.hidden,
              band: _myHotspot.band,
              hostIp: coordinatorHost,
              sendingProfile: _myHotspot.sendingProfile,
              phoneHotspotActive: _myHotspot.phoneHotspotActive,
            );
          }
          _pairFeedback = (
            text:
                'Connected to the desktop. Nearby devices will appear in Radar.',
            isError: false,
          );
        });
        final coordinatorHost = _hotspotCoordinatorHostAddress;
        if (_requiresRemoteCoordinator &&
            _myHotspot.phoneHotspotActive &&
            coordinatorHost != null) {
          unawaited(
            _client.pingHotspot(
              active: true,
              ssid: _myHotspot.ssid,
              hostIp: coordinatorHost,
              ownerPeerId: _deviceId,
              ownerName: _deviceName,
              source: 'system-settings',
            ),
          );
        }
        final pendingPairCode = _pendingPairCode;
        if (pendingPairCode != null) {
          _pendingPairCode = null;
          _client.requestPairCode(
            pendingPairCode,
            pairingMode: _pendingPairingMode,
          );
          setState(() {
            _pairFeedback = (
              text: 'Pairing request sent. Approve it on the other device.',
              isError: false,
            );
          });
        }
      } else if (type == 'connection:error') {
        _pendingPairCode = null;
        setState(() => _coordinatorConnected = false);
        if (msg['message'] != null) {
          setState(() {
            _pairFeedback = (
              text:
                  'Could not connect to SageSend coordinator: ${msg['message']}',
              isError: true,
            );
          });
        }
      } else if (type == 'pair:pending') {
        final linkKey = msg['linkKey'] as String? ?? '';
        final targetName = msg['targetName'] as String? ?? 'device';
        setState(() {
          _pairFeedback = (
            text: 'Request sent to $targetName. Shared key: $linkKey.',
            isError: false,
          );
        });
        _showSaveStatus('Pair request sent. Shared key: $linkKey');
      } else if (type == 'pair:error') {
        _pendingSendPeerId = null;
        _pendingPairCode = null;
        final message = msg['message'] as String? ?? 'Pairing request failed.';
        setState(() {
          _pairFeedback = (
            text: message,
            isError: true,
          );
        });
        _showSaveStatus(message);
      } else if (type == 'peers:sync' && msg['peers'] is List) {
        setState(() {
          _peers = (msg['peers'] as List)
              .map((p) => PeerDevice.fromJson(p as Map<String, dynamic>))
              .toList();
        });
      } else if (type == 'hotspot:sync' && msg['hotspots'] is List) {
        setState(() {
          _sharedHotspots = (msg['hotspots'] as List)
              .map((h) =>
                  CustomHotspotConfig.fromJson(h as Map<String, dynamic>))
              .toList();
        });
      } else if (type == 'hotspot:ping' && mounted) {
        final active = msg['active'] as bool? ?? true;
        final ssid = msg['ssid'] as String? ?? 'Phone Hotspot';
        final hostIp = msg['hostIp'] as String?;
        final ownerName = msg['ownerName'] as String? ?? 'Nearby Device';
        setState(() {
          _hotspotPingNotice = active
              ? (ssid: ssid, hostIp: hostIp, ownerName: ownerName)
              : null;
        });
        if (active && _chimeEnabled) {
          HapticFeedback.mediumImpact();
        }
      } else if (type == 'pair:incoming' && mounted) {
        final req = IncomingPairRequest(
          requestId: msg['requestId'] as String? ?? '',
          fromPeerId: msg['fromPeerId'] as String? ?? '',
          fromName: msg['fromName'] as String? ?? 'Device',
          fromPlatform: msg['fromPlatform'] as String? ?? 'Web',
          fromPairCode: msg['fromPairCode'] as String? ?? '000000',
          pairingMode: PairingMode.fromWire(msg['pairingMode'] as String?),
          linkKey: msg['linkKey'] as String? ?? '',
        );
        _showIncomingPairDialog(req);
      } else if (type == 'pair:established' && msg['peerId'] != null) {
        final peerId = msg['peerId'] as String;
        final peerName = msg['peerName'] as String? ?? 'Nearby device';
        final linkKey = msg['linkKey'] as String? ?? '';
        final shouldContinueToSend = _pendingSendPeerId == peerId;
        if (shouldContinueToSend) _pendingSendPeerId = null;
        setState(() {
          _selectedIndex = 0;
          _selectedTargetIds = [peerId];
          _pairFeedback = (
            text: 'Connected to $peerName. Shared key: $linkKey.',
            isError: false,
          );
        });
        _showSaveStatus('Connected to $peerName. Shared key: $linkKey');
        if (shouldContinueToSend) {
          WidgetsBinding.instance.addPostFrameCallback((_) {
            if (mounted) {
              unawaited(_showSendModeDialog(peerId, peerName, linkKey));
            }
          });
        }
      } else if (type == 'transfer:stored' && mounted) {
        _handleStoredTransfer(msg);
      }
    }, onError: (_) {
      if (mounted) setState(() => _coordinatorConnected = false);
    }, onDone: () {
      if (mounted) setState(() => _coordinatorConnected = false);
    });
  }

  void _handleStoredTransfer(Map<String, dynamic> message) {
    final downloadPath = message['downloadPath'];
    if (downloadPath is! String || !downloadPath.startsWith('/d/')) {
      _showSaveStatus('Received file has an invalid download link.');
      return;
    }

    final fileName = message['fileName'] as String? ?? 'received-file';
    final downloadUrl =
        Uri.parse(_client.coordinatorBaseUrl).resolve(downloadPath).toString();
    final transferId = message['transferId'] as String? ?? downloadPath;
    setState(() {
      if (!_links.any((link) => link.token == transferId)) {
        _links.insert(
          0,
          ShareLinkItem(
            token: transferId,
            fileName: fileName,
            fileSize: message['fileSize'] as int? ?? 0,
            url: downloadUrl,
            hasPin: message['hasPin'] as bool? ?? false,
            downloads: 0,
            maxDownloads: message['maxDownloads'] as int? ?? 10,
            encrypted: message['encrypted'] as bool? ?? false,
          ),
        );
      }
    });

    if (!kIsWeb && Platform.isAndroid) {
      _incomingSaveQueue.add((
        url: downloadUrl,
        fileName: fileName,
        sender: message['fromPeerName'] as String? ?? 'Nearby device',
        fileSize: message['fileSize'] as int? ?? 0,
        hasPin: message['hasPin'] as bool? ?? false,
        encrypted: message['encrypted'] as bool? ?? false,
      ));
      unawaited(_promptToSaveNextIncomingFile());
    }
  }

  Future<void> _promptToSaveNextIncomingFile() async {
    if (_isPromptingToSave || _incomingSaveQueue.isEmpty || !mounted) return;
    _isPromptingToSave = true;
    final incoming = _incomingSaveQueue.removeFirst();
    var shouldSave = false;
    try {
      await showDialog<void>(
        context: context,
        builder: (dialogContext) => AlertDialog(
          title: const Text('File received'),
          content: Text(
            '${incoming.sender} sent ${incoming.fileName} '
            '(${incoming.fileSize} bytes). '
            '${incoming.encrypted ? 'It is encrypted; the saved file remains encrypted. ' : ''}'
            'Choose a folder to save it now?',
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.of(dialogContext).pop(),
              child: const Text('Later'),
            ),
            FilledButton(
              onPressed: () {
                shouldSave = true;
                Navigator.of(dialogContext).pop();
              },
              child: const Text('Choose folder'),
            ),
          ],
        ),
      );
      if (shouldSave) {
        var url = incoming.url;
        if (incoming.hasPin) {
          final pin = await _promptForTransferPin();
          if (pin == null) {
            _showSaveStatus(
                'Save cancelled. The share link remains available in Links.');
          } else {
            final uri = Uri.parse(url);
            url = uri.replace(
              queryParameters: {...uri.queryParameters, 'pin': pin},
            ).toString();
            await _saveUrlToPickedFolder(
              url,
              incoming.fileName,
              encrypted: incoming.encrypted,
            );
          }
        } else {
          await _saveUrlToPickedFolder(
            url,
            incoming.fileName,
            encrypted: incoming.encrypted,
          );
        }
      }
    } finally {
      _isPromptingToSave = false;
    }

    if (mounted && _incomingSaveQueue.isNotEmpty) {
      unawaited(_promptToSaveNextIncomingFile());
    }
  }

  Future<String?> _promptForTransferPin() async {
    final controller = TextEditingController();
    try {
      return await showDialog<String>(
        context: context,
        builder: (dialogContext) => AlertDialog(
          title: const Text('Enter transfer PIN'),
          content: TextField(
            controller: controller,
            autofocus: true,
            obscureText: true,
            decoration: const InputDecoration(labelText: 'PIN'),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.of(dialogContext).pop(),
              child: const Text('Cancel'),
            ),
            FilledButton(
              onPressed: () => Navigator.of(dialogContext).pop(controller.text),
              child: const Text('Continue'),
            ),
          ],
        ),
      );
    } finally {
      controller.dispose();
    }
  }

  Future<void> _saveUrlToPickedFolder(
    String url,
    String fileName, {
    bool encrypted = false,
  }) async {
    try {
      final savedName = await FileSaveService.saveUrlToPickedFolder(
        url: url,
        fileName: fileName,
      );
      if (!mounted) return;
      _showSaveStatus(
        savedName == null
            ? 'Save cancelled. The share link remains available in Links.'
            : 'Saved ${encrypted ? 'encrypted ' : ''}$savedName to the selected folder.',
      );
    } on PlatformException catch (error) {
      if (mounted) {
        _showSaveStatus(error.message ?? 'Could not save $fileName.');
      }
    } on MissingPluginException {
      if (mounted) {
        _showSaveStatus('Folder saving is unavailable on this device.');
      }
    } on UnsupportedError catch (error) {
      if (mounted) {
        _showSaveStatus(error.message ?? 'Folder saving is unavailable.');
      }
    }
  }

  Future<void> _saveShareLink(ShareLinkItem item) async {
    var url = item.url;
    if (item.hasPin) {
      final pin = await _promptForTransferPin();
      if (pin == null) return;
      final uri = Uri.parse(url);
      url = uri.replace(
        queryParameters: {...uri.queryParameters, 'pin': pin},
      ).toString();
    }
    await _saveUrlToPickedFolder(
      url,
      item.fileName,
      encrypted: item.encrypted,
    );
  }

  void _showSaveStatus(String message) {
    _scaffoldMessengerKey.currentState?.showSnackBar(
      SnackBar(content: Text(message)),
    );
  }

  void _showIncomingPairDialog(IncomingPairRequest req) {
    showDialog<void>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text('Pair with ${req.fromName}?'),
        content: Text(
          '${req.pairingMode.label} request from ${req.fromPlatform}.\n\nShared pairing key: ${req.linkKey}\n\nBoth devices should show the same key before you confirm.',
        ),
        actions: [
          OutlinedButton(
            onPressed: () {
              _client.declinePair(req.requestId, req.fromPeerId);
              Navigator.of(ctx).pop();
            },
            child: const Text('Decline'),
          ),
          FilledButton(
            onPressed: () {
              _client.acceptPair(req.requestId, req.fromPeerId,
                  pairingMode: req.pairingMode);
              Navigator.of(ctx).pop();
            },
            child: const Text('Confirm Pair'),
          ),
        ],
      ),
    );
  }

  void _regeneratePairKey() {
    final nextKey = _generatePairKey();
    setState(() => _pairCode = nextKey);
    _client.updatePresence(
      name: _deviceName,
      transport: _transport,
      visibility: _visibility,
      pairCode: nextKey,
    );
  }

  void _toggleTarget(String id) {
    setState(() {
      if (id == 'http-vault') {
        _selectedTargetIds = ['http-vault'];
        return;
      }
      final peersOnly =
          _selectedTargetIds.where((t) => t != 'http-vault').toList();
      if (peersOnly.contains(id)) {
        peersOnly.remove(id);
      } else {
        peersOnly.add(id);
      }
      _selectedTargetIds = peersOnly.isEmpty ? ['http-vault'] : peersOnly;
    });
  }

  Future<void> _handleScannedPairQr(String rawValue) async {
    final scanned = PairingQr.parse(rawValue);
    if (scanned == null) {
      setState(() {
        _pairFeedback = (
          text:
              'This QR is not a SageSend pairing code. Scan the pairing QR, not the Wi-Fi QR.',
          isError: true,
        );
      });
      return;
    }

    final serverUrls = scanned.serverUrls.isNotEmpty
        ? scanned.serverUrls
        : _nearbyCoordinators.map((device) => device.baseUrl).toList();
    final connectedServerMatches = _coordinatorConnected &&
        serverUrls
            .any((url) => _sameCoordinator(url, _client.coordinatorBaseUrl));
    if (serverUrls.isNotEmpty && !connectedServerMatches) {
      setState(() {
        _pairFeedback = (
          text: 'Checking the SageSend coordinator address in the QR…',
          isError: false,
        );
      });
      final serverUrl = await _client.findReachableCoordinator(serverUrls);
      if (!mounted) return;
      if (serverUrl == null) {
        setState(() {
          _pairFeedback = (
            text:
                'Could not reach the SageSend server in this QR. Join the same Wi-Fi/hotspot and allow SageSend through the desktop firewall.',
            isError: true,
          );
        });
        return;
      }
      _pendingPairCode = scanned.code;
      _pendingPairingMode = PairingMode.qrCode;
      setState(() {
        _pairFeedback = (text: 'Connecting to SageSend…', isError: false);
      });
      _updateCoordinatorUrl(serverUrl);
      return;
    }

    if (!_coordinatorConnected) {
      setState(() {
        _pairFeedback = (
          text:
              'Connect to the desktop coordinator first, then scan its pairing QR again.',
          isError: true,
        );
      });
      return;
    }

    _client.requestPairCode(scanned.code);
    setState(() {
      _pairFeedback = (
        text: 'Pairing request sent. Approve it on the other device.',
        isError: false,
      );
    });
  }

  bool _sameCoordinator(String first, String second) {
    final firstUri = Uri.tryParse(first);
    final secondUri = Uri.tryParse(second);
    if (firstUri == null || secondUri == null) return false;
    return firstUri.scheme == secondUri.scheme &&
        firstUri.host == secondUri.host &&
        firstUri.port == secondUri.port;
  }

  String? _resolveCoordinatorUrl(String hostOrUrl) {
    final value = hostOrUrl.trim();
    if (value.isEmpty) return null;
    final candidate = Uri.tryParse(
      value.contains('://') ? value : 'http://$value',
    );
    if (candidate == null || candidate.host.isEmpty) return null;
    final isLegacyGateway =
        (candidate.host == '192.168.43.1' && candidate.port == 2001) ||
            (candidate.host == '172.20.10.1' && candidate.port == 2006) ||
            (candidate.host == '192.168.137.1' && candidate.port == 2024);
    if (isLegacyGateway ||
        candidate.host == '127.0.0.1' ||
        candidate.host == 'localhost' ||
        candidate.host == '::1') {
      final discovered =
          _nearbyCoordinators.isEmpty ? null : _nearbyCoordinators.first;
      if (discovered != null) return discovered.baseUrl;
      final current = Uri.tryParse(_client.coordinatorBaseUrl);
      if (current != null &&
          current.host != '127.0.0.1' &&
          current.host != 'localhost' &&
          current.host != '::1') {
        return _client.coordinatorBaseUrl;
      }
      return null;
    }

    return Uri(
      scheme: candidate.scheme == 'https' ? 'https' : 'http',
      host: candidate.host,
      port: candidate.hasPort ? candidate.port : 3000,
    ).toString();
  }

  void _updateCoordinatorUrl(String url) {
    _client.updateCoordinatorUrl(url);
    SharedPreferences.getInstance().then((preferences) {
      preferences.setString(
        'sagesend_coordinator_url',
        _client.coordinatorBaseUrl,
      );
    });
    setState(() {
      _myHotspot = CustomHotspotConfig(
        ownerPeerId: _deviceId,
        ownerName: _deviceName,
        pairCode: _pairCode,
        ssid: _myHotspot.ssid,
        password: _myHotspot.password,
        security: _myHotspot.security,
        hidden: _myHotspot.hidden,
        band: _myHotspot.band,
        hostIp: _hotspotCoordinatorHostAddress ?? '',
        sendingProfile: _myHotspot.sendingProfile,
        phoneHotspotActive: _myHotspot.phoneHotspotActive,
      );
    });
    _connectSignaling();
    _client.fetchHotspots().then((list) {
      if (mounted) setState(() => _sharedHotspots = list);
    });
  }

  Future<void> _connectToHotspot(CustomHotspotConfig hotspot) async {
    final serviceUrl = _resolveCoordinatorUrl(hotspot.hostIp);
    if (serviceUrl == null) {
      throw StateError(
        'This hotspot profile has no reachable SageSend server address. '
        'Use the desktop coordinator address ending in :3000, not the phone gateway.',
      );
    }

    _pendingPairCode = RegExp(r'^\d{6}$').hasMatch(hotspot.pairCode ?? '')
        ? hotspot.pairCode
        : null;
    _pendingPairingMode = PairingMode.hotspotLan;
    _updateCoordinatorUrl(serviceUrl);
    setState(() {
      _pairFeedback = (
        text:
            'Joined ${hotspot.ssid}; connecting to SageSend and requesting pairing…',
        isError: false,
      );
    });
  }

  Future<void> _handleRadarPeerTap(PeerDevice peer) async {
    if (!_coordinatorConnected) {
      _showSaveStatus(
          'Looking for the SageSend desktop. Join its hotspot and try again.');
      return;
    }
    if (!peer.isPaired) {
      if (!RegExp(r'^\d{6}$').hasMatch(peer.pairCode)) {
        _showSaveStatus(
            'That device has no valid pairing code. Reconnect and try again.');
        return;
      }
      _pendingSendPeerId = peer.id;
      setState(() {
        _selectedTargetIds = [peer.id];
        _pairFeedback = (
          text: 'Requesting ${peer.name}. Waiting for approval…',
          isError: false,
        );
      });
      _client.requestPairCode(
        peer.pairCode,
        pairingMode: PairingMode.hotspotLan,
      );
      _showSaveStatus('Connection request sent to ${peer.name}.');
      return;
    }

    await _showSendModeDialog(peer.id, peer.name);
  }

  Future<void> _showSendModeDialog(
    String peerId,
    String peerName, [
    String? linkKey,
  ]) async {
    var selectedMode = _transport;
    final mode = await showDialog<TransportMode>(
      context: context,
      builder: (dialogContext) => StatefulBuilder(
        builder: (context, setDialogState) => AlertDialog(
          title: Text('Send to $peerName'),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                linkKey == null || linkKey.isEmpty
                    ? 'Choose the sending mode, then select the files.'
                    : 'Connected. Shared pairing key: $linkKey\nChoose the sending mode, then select the files.',
              ),
              const SizedBox(height: 12),
              DropdownButtonFormField<TransportMode>(
                initialValue: selectedMode,
                decoration: const InputDecoration(labelText: 'Sending mode'),
                items: TransportMode.values
                    .map(
                      (mode) => DropdownMenuItem(
                        value: mode,
                        child: Text(mode.label),
                      ),
                    )
                    .toList(),
                onChanged: (mode) {
                  if (mode != null) setDialogState(() => selectedMode = mode);
                },
              ),
            ],
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.of(dialogContext).pop(),
              child: const Text('Cancel'),
            ),
            FilledButton.icon(
              onPressed: () => Navigator.of(dialogContext).pop(selectedMode),
              icon: const Icon(Icons.upload_file, size: 18),
              label: const Text('Choose files'),
            ),
          ],
        ),
      ),
    );
    if (mode == null || !mounted) return;

    setState(() {
      _transport = mode;
      _selectedTargetIds = [peerId];
    });
    _client.updatePresence(
      name: _deviceName,
      transport: mode,
      visibility: _visibility,
    );
    _hotspotSendController.add(
      HotspotSendCommand(
        profile: mode,
        targetPeerId: peerId,
        targetPeerName: peerName,
      ),
    );
  }

  void _openPairSheet(BuildContext ctx) {
    showModalBottomSheet<void>(
      context: ctx,
      isScrollControlled: true,
      backgroundColor: Theme.of(ctx).colorScheme.surface,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
      ),
      builder: (sheetCtx) => PairDeviceSheet(
        localPairCode: _pairCode,
        localDeviceName: _deviceName,
        pairBaseUrl: _client.coordinatorBaseUrl,
        coordinatorConnected: _coordinatorConnected,
        discoveryError: _discoveryError,
        nearbyCoordinators: _nearbyCoordinators,
        onlinePeers:
            _peers.where((p) => p.id != _deviceId && !p.isPaired).toList(),
        pairFeedback: _pairFeedback,
        pairedPeers:
            _peers.where((p) => p.id != _deviceId && p.isPaired).toList(),
        onRegenerateCode: () {
          _regeneratePairKey();
          Navigator.of(sheetCtx).pop();
          _openPairSheet(ctx);
        },
        onSubmitCode: (code, mode) {
          if (!_coordinatorConnected) {
            setState(() {
              _pairFeedback = (
                text:
                    'Connect to a SageSend coordinator before requesting a pair.',
                isError: true,
              );
            });
            return;
          }
          setState(() => _pairFeedback = null);
          _client.requestPairCode(code, pairingMode: mode);
        },
        onUnpairPeer: (peerId) => _client.unpairPeer(peerId),
        onSelectTarget: (peerId) => setState(() {
          _selectedIndex = 0;
          _selectedTargetIds = [peerId];
        }),
        onUpdateCoordinatorUrl: _updateCoordinatorUrl,
        onScanQr: _handleScannedPairQr,
        showQrScanner: !kIsWeb && (Platform.isAndroid || Platform.isIOS),
      ),
    );
  }

  void _openHotspotSheet(BuildContext ctx) {
    showModalBottomSheet<void>(
      context: ctx,
      isScrollControlled: true,
      backgroundColor: Theme.of(ctx).colorScheme.surface,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
      ),
      builder: (sheetCtx) => CustomHotspotSheet(
        localDeviceId: _deviceId,
        localDeviceName: _deviceName,
        localPairCode: _pairCode,
        coordinatorHostAddress: _hotspotCoordinatorHostAddress ?? '',
        activeTransport: _transport,
        myHotspot: _myHotspot,
        sharedHotspots: _sharedHotspots,
        isSharingOwn: _sharedHotspots.any((h) => h.ownerPeerId == _deviceId),
        coordinatorConnected: _coordinatorConnected,
        onSaveAndShare: (config) async {
          if (!_coordinatorConnected) {
            throw StateError(
              'Not connected to the desktop. Join the desktop to this phone '
              'hotspot and wait for SageSend to connect before sharing.',
            );
          }
          await _client.publishHotspot(
            config,
            allowLoopback: !_requiresRemoteCoordinator,
          );
          if (!mounted || !sheetCtx.mounted) return;
          setState(() => _myHotspot = config);
        },
        onStopSharing: () {
          if (!_coordinatorConnected) {
            throw StateError('Connect to the SageSend coordinator first.');
          }
          return _client.clearHotspot(
            _deviceId,
            allowLoopback: !_requiresRemoteCoordinator,
          );
        },
        onConnectToHotspot: (hotspot) async {
          await _connectToHotspot(hotspot);
          setState(() => _transport = hotspot.sendingProfile);
          _client.updatePresence(
            name: _deviceName,
            transport: hotspot.sendingProfile,
            visibility: _visibility,
          );
          if (hotspot.ownerPeerId != null && hotspot.ownerPeerId != _deviceId) {
            setState(() => _selectedTargetIds = [hotspot.ownerPeerId!]);
          }
        },
      ),
    );
  }

  @override
  void dispose() {
    if (!kIsWeb && Platform.isAndroid) {
      _nativeChannel.setMethodCallHandler(null);
    }
    _discoverySub?.cancel();
    _discovery.dispose();
    _systemHotspotSub?.cancel();
    _hotspotSendController.close();
    _wsSub?.cancel();
    _client.dispose();
    super.dispose();
  }

  void _toggleTheme() {
    setState(() {
      _themeMode =
          _themeMode == ThemeMode.light ? ThemeMode.dark : ThemeMode.light;
    });
  }

  @override
  Widget build(BuildContext context) {
    final isDark = _themeMode == ThemeMode.dark;

    return MaterialApp(
      title: 'SageSend',
      debugShowCheckedModeBanner: false,
      scaffoldMessengerKey: _scaffoldMessengerKey,
      themeMode: _themeMode,
      theme: SageSendTheme.light(),
      darkTheme: SageSendTheme.dark(),
      home: Builder(
        builder: (appContext) => LayoutBuilder(
          builder: (context, constraints) {
            final isDesktop = constraints.maxWidth >= 900;

            final pages = [
              RadarHomeScreen(
                client: _client,
                localDeviceId: _deviceId,
                localDeviceName: _deviceName,
                localPairCode: _pairCode,
                peers: _peers,
                selectedTargetIds: _selectedTargetIds,
                visibility: _visibility,
                transport: _transport,
                tasks: _tasks,
                chimeEnabled: _chimeEnabled,
                onToggleTarget: _toggleTarget,
                onRadarPeerTap: _handleRadarPeerTap,
                onVisibilityChanged: (vis) {
                  setState(() => _visibility = vis);
                  _client.updatePresence(
                      name: _deviceName,
                      transport: _transport,
                      visibility: vis);
                },
                onTransportChanged: (mode) {
                  setState(() => _transport = mode);
                  _client.updatePresence(
                      name: _deviceName,
                      transport: mode,
                      visibility: _visibility);
                },
                onToggleChime: () =>
                    setState(() => _chimeEnabled = !_chimeEnabled),
                onOpenPairSheet: () => _openPairSheet(appContext),
                onOpenHotspotSheet: () => _openHotspotSheet(appContext),
                sharedHotspotsCount: _sharedHotspots
                    .where((h) => h.ownerPeerId != _deviceId)
                    .length,
                isSharingHotspot:
                    _sharedHotspots.any((h) => h.ownerPeerId == _deviceId),
                hotspotSendStream: _hotspotSendController.stream,
                onTaskUpdated: (task) {
                  setState(() {
                    final idx = _tasks.indexWhere((t) => t.id == task.id);
                    if (idx == -1) {
                      _tasks.insert(0, task);
                    } else {
                      _tasks[idx] = task;
                    }
                    if (task.status == 'completed' && task.httpUrl != null) {
                      _links.insert(
                        0,
                        ShareLinkItem(
                          token: task.id,
                          fileName: task.fileName,
                          fileSize: task.totalBytes,
                          url: task.httpUrl!,
                          hasPin: false,
                          downloads: 0,
                          maxDownloads: 10,
                          encrypted: task.encrypted,
                          isBundle: task.isBundle,
                        ),
                      );
                      _history.insert(
                        0,
                        TransferHistoryEntry(
                          id: task.id,
                          fileName: task.fileName,
                          fileSize: task.totalBytes,
                          direction: 'send',
                          peerName: task.peerName,
                          mode: task.mode,
                          completedAt: DateTime.now(),
                          sha256: task.sha256,
                          httpUrl: task.httpUrl,
                          encrypted: task.encrypted,
                          isBundle: task.isBundle,
                        ),
                      );
                    }
                  });
                },
                onBundleLinkCreated: (bundle) {
                  setState(() {
                    _links.insert(0, bundle);
                    _history.insert(
                      0,
                      TransferHistoryEntry(
                        id: bundle.token,
                        fileName: bundle.fileName,
                        fileSize: bundle.fileSize,
                        direction: 'send',
                        peerName: 'Streaming ZIP Bundle',
                        mode: _transport,
                        completedAt: DateTime.now(),
                        httpUrl: bundle.url,
                        isBundle: true,
                      ),
                    );
                  });
                },
              ),
              HttpLinksScreen(
                links: _links,
                onSaveLink: _saveShareLink,
                showSaveButton: !kIsWeb && Platform.isAndroid,
              ),
              ClipboardBeamScreen(
                snippets: _snippets,
                onSendSnippet: (text) {
                  setState(() {
                    _snippets.insert(
                      0,
                      ClipboardSnippet(
                        id: DateTime.now().microsecondsSinceEpoch.toString(),
                        peerName: 'LAN Broadcast',
                        text: text,
                        incoming: false,
                        timestamp: DateTime.now(),
                      ),
                    );
                  });
                },
              ),
              HistoryScreen(
                entries: _history,
                onClearHistory: () => setState(() => _history.clear()),
              ),
            ];

            return Scaffold(
              appBar: AppBar(
                title: const Text('SageSend'),
                bottom: PreferredSize(
                  preferredSize: const Size.fromHeight(1),
                  child:
                      Divider(height: 1, color: Theme.of(context).dividerColor),
                ),
                actions: [
                  Padding(
                    padding: const EdgeInsets.only(right: 16),
                    child: FilledButton.icon(
                      onPressed: _toggleTheme,
                      icon: Icon(isDark ? Icons.light_mode : Icons.dark_mode,
                          size: 16),
                      label: Text(isDark ? 'Warm Ivory' : 'Pure Black'),
                    ),
                  ),
                ],
              ),
              body: Column(
                children: [
                  if (_hotspotPingNotice != null)
                    Container(
                      width: double.infinity,
                      padding: const EdgeInsets.symmetric(
                          horizontal: 16, vertical: 10),
                      decoration: BoxDecoration(
                        color: Theme.of(context).colorScheme.primary,
                      ),
                      child: Row(
                        children: [
                          Icon(
                            Icons.wifi_tethering,
                            size: 18,
                            color: Theme.of(context).colorScheme.onPrimary,
                          ),
                          const SizedBox(width: 10),
                          Expanded(
                            child: Text(
                              'Hotspot Active: ${_hotspotPingNotice!.ssid} (${_hotspotPingNotice!.hostIp}) · ${_hotspotPingNotice!.ownerName}',
                              style: TextStyle(
                                color: Theme.of(context).colorScheme.onPrimary,
                                fontWeight: FontWeight.w600,
                                fontSize: 13,
                              ),
                            ),
                          ),
                          TextButton(
                            onPressed: () => _openHotspotSheet(appContext),
                            child: Text(
                              'Open',
                              style: TextStyle(
                                  color:
                                      Theme.of(context).colorScheme.onPrimary),
                            ),
                          ),
                          IconButton(
                            onPressed: () =>
                                setState(() => _hotspotPingNotice = null),
                            icon: Icon(
                              Icons.close,
                              size: 16,
                              color: Theme.of(context).colorScheme.onPrimary,
                            ),
                          ),
                        ],
                      ),
                    ),
                  Expanded(
                    child: isDesktop
                        ? Row(
                            children: [
                              NavigationRail(
                                selectedIndex: _selectedIndex,
                                onDestinationSelected: (i) =>
                                    setState(() => _selectedIndex = i),
                                backgroundColor:
                                    Theme.of(context).scaffoldBackgroundColor,
                                labelType: NavigationRailLabelType.all,
                                destinations: const [
                                  NavigationRailDestination(
                                    icon: Icon(Icons.radar),
                                    label: Text('Transfer'),
                                  ),
                                  NavigationRailDestination(
                                    icon: Icon(Icons.link),
                                    label: Text('HTTP Links'),
                                  ),
                                  NavigationRailDestination(
                                    icon: Icon(Icons.content_paste_go),
                                    label: Text('Clipboard'),
                                  ),
                                  NavigationRailDestination(
                                    icon: Icon(Icons.history),
                                    label: Text('History'),
                                  ),
                                ],
                              ),
                              VerticalDivider(
                                  width: 1,
                                  color: Theme.of(context).dividerColor),
                              Expanded(child: pages[_selectedIndex]),
                            ],
                          )
                        : pages[_selectedIndex],
                  ),
                ],
              ),
              bottomNavigationBar: isDesktop
                  ? null
                  : NavigationBar(
                      selectedIndex: _selectedIndex,
                      onDestinationSelected: (i) =>
                          setState(() => _selectedIndex = i),
                      backgroundColor: Theme.of(context).colorScheme.surface,
                      destinations: const [
                        NavigationDestination(
                            icon: Icon(Icons.radar), label: 'Transfer'),
                        NavigationDestination(
                            icon: Icon(Icons.link), label: 'HTTP Links'),
                        NavigationDestination(
                            icon: Icon(Icons.content_paste_go),
                            label: 'Clipboard'),
                        NavigationDestination(
                            icon: Icon(Icons.history), label: 'History'),
                      ],
                    ),
            );
          },
        ),
      ),
    );
  }
}

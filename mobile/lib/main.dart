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
import 'services/mobile_hotspot_service.dart';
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
  ThemeMode _themeMode = ThemeMode.light;
  int _selectedIndex = 0;
  bool _chimeEnabled = true;
  final _client = TransferEngineClient();
  final _hotspotSendController = StreamController<HotspotSendCommand>.broadcast();
  StreamSubscription<Map<String, dynamic>>? _wsSub;
  StreamSubscription<HotspotSystemStatus>? _systemHotspotSub;
  ({String ssid, String hostIp, String ownerName})? _hotspotPingNotice;

  late final String _deviceId;
  late final String _deviceName;
  late final String _platform;
  late String _pairCode;

  VisibilityMode _visibility = VisibilityMode.everyone;
  TransportMode _transport = TransportMode.lanWifi;
  List<String> _selectedTargetIds = ['http-vault'];

  List<PeerDevice> _peers = [];
  List<CustomHotspotConfig> _sharedHotspots = [];
  late CustomHotspotConfig _myHotspot;
  final List<TransferTask> _tasks = [];
  final List<ShareLinkItem> _links = [];
  final List<TransferHistoryEntry> _history = [];
  final List<ClipboardSnippet> _snippets = [];

  String _generatePairKey() {
    final rng = Random.secure();
    return '${100000 + rng.nextInt(900000)}';
  }

  @override
  void initState() {
    super.initState();
    final rng = Random.secure();
    _deviceId = 'ss-${DateTime.now().microsecondsSinceEpoch}-${rng.nextInt(999)}';
    _platform = _detectPlatform();
    _deviceName = '$_platform-${100 + rng.nextInt(899)}';
    _pairCode = _generatePairKey();
    _myHotspot = CustomHotspotConfig(
      ownerPeerId: _deviceId,
      ownerName: _deviceName,
      pairCode: _pairCode,
      ssid: 'SageSend-${1000 + rng.nextInt(8999)}',
      password: 'sage${100000 + rng.nextInt(899999)}',
      hostIp: _client.coordinatorHostAddress,
    );
    _initializeCoordinator();
    _systemHotspotSub = MobileHotspotService.watchSystemHotspot(
      fallbackSsid: _myHotspot.ssid,
    ).listen((status) {
      if (!mounted) return;
      final resolvedSsid = status.ssid ?? _myHotspot.ssid;
      final resolvedHost = _client.coordinatorHostAddress;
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
          hostIp: resolvedHost,
          sendingProfile: _myHotspot.sendingProfile,
          phoneHotspotActive: status.active,
        );
        _hotspotPingNotice = status.active
            ? (ssid: resolvedSsid, hostIp: resolvedHost, ownerName: _deviceName)
            : null;
      });
      if (_chimeEnabled && status.active) {
        HapticFeedback.mediumImpact();
      }
      _client.pingHotspot(
        active: status.active,
        ssid: resolvedSsid,
        hostIp: resolvedHost,
        ownerPeerId: _deviceId,
        ownerName: _deviceName,
        interfaceName: status.interfaceName,
        source: 'system-settings',
      );
    });
  }

  Future<void> _initializeCoordinator() async {
    final preferences = await SharedPreferences.getInstance();
    final savedUrl = preferences.getString('sagesend_coordinator_url');
    if (savedUrl != null && savedUrl.trim().isNotEmpty) {
      _client.updateCoordinatorUrl(savedUrl);
      _myHotspot = CustomHotspotConfig(
        ownerPeerId: _deviceId,
        ownerName: _deviceName,
        pairCode: _pairCode,
        ssid: _myHotspot.ssid,
        password: _myHotspot.password,
        security: _myHotspot.security,
        hidden: _myHotspot.hidden,
        band: _myHotspot.band,
        hostIp: _client.coordinatorHostAddress,
        sendingProfile: _myHotspot.sendingProfile,
        phoneHotspotActive: _myHotspot.phoneHotspotActive,
      );
    }

    _connectSignaling();
    final hotspots = await _client.fetchHotspots();
    if (mounted && hotspots.isNotEmpty) {
      setState(() => _sharedHotspots = hotspots);
    }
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
    _wsSub?.cancel();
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
      if (type == 'peers:sync' && msg['peers'] is List) {
        setState(() {
          _peers = (msg['peers'] as List)
              .map((p) => PeerDevice.fromJson(p as Map<String, dynamic>))
              .toList();
        });
      } else if (type == 'hotspot:sync' && msg['hotspots'] is List) {
        setState(() {
          _sharedHotspots = (msg['hotspots'] as List)
              .map((h) => CustomHotspotConfig.fromJson(h as Map<String, dynamic>))
              .toList();
        });
      } else if (type == 'hotspot:ping' && mounted) {
        final active = msg['active'] as bool? ?? true;
        final ssid = msg['ssid'] as String? ?? 'Phone Hotspot';
        final hostIp = msg['hostIp'] as String? ?? '192.168.43.1:2001';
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
        );
        _showIncomingPairDialog(req);
      } else if (type == 'pair:established' && msg['peerId'] != null) {
        setState(() => _selectedTargetIds = [msg['peerId'] as String]);
      }
    }, onError: (_) {
      // Coordinator offline when running standalone mobile preview
    });
  }

  void _showIncomingPairDialog(IncomingPairRequest req) {
    showDialog<void>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text('Pair with ${req.fromName}?'),
        content: Text(
          '${req.pairingMode.label} request from ${req.fromPlatform} (code ${req.fromPairCode}). Pair for direct drops and Contacts-Only discovery.',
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
              _client.acceptPair(req.requestId, req.fromPeerId, pairingMode: req.pairingMode);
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
      final peersOnly = _selectedTargetIds.where((t) => t != 'http-vault').toList();
      if (peersOnly.contains(id)) {
        peersOnly.remove(id);
      } else {
        peersOnly.add(id);
      }
      _selectedTargetIds = peersOnly.isEmpty ? ['http-vault'] : peersOnly;
    });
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
        pairedPeers: _peers.where((p) => p.id != _deviceId && p.isPaired).toList(),
        onRegenerateCode: () {
          _regeneratePairKey();
          Navigator.of(sheetCtx).pop();
          _openPairSheet(ctx);
        },
        onSubmitCode: (code, mode) => _client.requestPairCode(code, pairingMode: mode),
        onUnpairPeer: (peerId) => _client.unpairPeer(peerId),
        onSelectTarget: (peerId) => setState(() => _selectedTargetIds = [peerId]),
        onUpdateCoordinatorUrl: (url) {
          _client.updateCoordinatorUrl(url);
          SharedPreferences.getInstance().then((preferences) {
            preferences.setString('sagesend_coordinator_url', _client.coordinatorBaseUrl);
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
              hostIp: _client.coordinatorHostAddress,
              sendingProfile: _myHotspot.sendingProfile,
              phoneHotspotActive: _myHotspot.phoneHotspotActive,
            );
          });
          _connectSignaling();
          _client.fetchHotspots().then((list) {
            if (mounted) {
              setState(() => _sharedHotspots = list);
            }
          });
        },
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
        coordinatorHostAddress: _client.coordinatorHostAddress,
        activeTransport: _transport,
        myHotspot: _myHotspot,
        sharedHotspots: _sharedHotspots,
        isSharingOwn: _sharedHotspots.any((h) => h.ownerPeerId == _deviceId),
        onSaveAndShare: (config) {
          setState(() => _myHotspot = config);
          _client.publishHotspot(config);
        },
        onStopSharing: () => _client.clearHotspot(_deviceId),
        onConnectToHotspot: (hotspot) {
          setState(() => _transport = hotspot.sendingProfile);
          _client.updatePresence(
            name: _deviceName,
            transport: hotspot.sendingProfile,
            visibility: _visibility,
          );
          if (hotspot.pairCode != null &&
              hotspot.pairCode!.length == 6 &&
              hotspot.pairCode != _pairCode) {
            _client.requestPairCode(
              hotspot.pairCode!,
              pairingMode: PairingMode.hotspotLan,
            );
          }
          if (hotspot.ownerPeerId != null && hotspot.ownerPeerId != _deviceId) {
            setState(() => _selectedTargetIds = [hotspot.ownerPeerId!]);
          }
        },
        onStartHotspotSend: (config, profile, {required encrypt, required bundleAsZip}) {
          setState(() {
            _transport = profile;
            _myHotspot = config;
          });
          _client.updatePresence(
            name: _deviceName,
            transport: profile,
            visibility: _visibility,
          );
          _client.publishHotspot(config);
          Navigator.of(sheetCtx).pop();
          _hotspotSendController.add(
            HotspotSendCommand(
              profile: profile,
              encrypt: encrypt,
              bundleAsZip: bundleAsZip,
            ),
          );
        },
      ),
    );
  }

  @override
  void dispose() {
    _systemHotspotSub?.cancel();
    _hotspotSendController.close();
    _wsSub?.cancel();
    _client.dispose();
    super.dispose();
  }

  void _toggleTheme() {
    setState(() {
      _themeMode = _themeMode == ThemeMode.light ? ThemeMode.dark : ThemeMode.light;
    });
  }

  @override
  Widget build(BuildContext context) {
    final isDark = _themeMode == ThemeMode.dark;

    return MaterialApp(
      title: 'SageSend',
      debugShowCheckedModeBanner: false,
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
                onVisibilityChanged: (vis) {
                  setState(() => _visibility = vis);
                  _client.updatePresence(name: _deviceName, transport: _transport, visibility: vis);
                },
                onTransportChanged: (mode) {
                  setState(() => _transport = mode);
                  _client.updatePresence(name: _deviceName, transport: mode, visibility: _visibility);
                },
                onToggleChime: () => setState(() => _chimeEnabled = !_chimeEnabled),
                onOpenPairSheet: () => _openPairSheet(appContext),
                onOpenHotspotSheet: () => _openHotspotSheet(appContext),
                sharedHotspotsCount: _sharedHotspots.where((h) => h.ownerPeerId != _deviceId).length,
                isSharingHotspot: _sharedHotspots.any((h) => h.ownerPeerId == _deviceId),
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
              HttpLinksScreen(links: _links),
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
                  child: Divider(height: 1, color: Theme.of(context).dividerColor),
                ),
                actions: [
                  Padding(
                    padding: const EdgeInsets.only(right: 16),
                    child: FilledButton.icon(
                      onPressed: _toggleTheme,
                      icon: Icon(isDark ? Icons.light_mode : Icons.dark_mode, size: 16),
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
                      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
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
                              style: TextStyle(color: Theme.of(context).colorScheme.onPrimary),
                            ),
                          ),
                          IconButton(
                            onPressed: () => setState(() => _hotspotPingNotice = null),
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
                                onDestinationSelected: (i) => setState(() => _selectedIndex = i),
                                backgroundColor: Theme.of(context).scaffoldBackgroundColor,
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
                              VerticalDivider(width: 1, color: Theme.of(context).dividerColor),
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
                      onDestinationSelected: (i) => setState(() => _selectedIndex = i),
                      backgroundColor: Theme.of(context).colorScheme.surface,
                      destinations: const [
                        NavigationDestination(icon: Icon(Icons.radar), label: 'Transfer'),
                        NavigationDestination(icon: Icon(Icons.link), label: 'HTTP Links'),
                        NavigationDestination(icon: Icon(Icons.content_paste_go), label: 'Clipboard'),
                        NavigationDestination(icon: Icon(Icons.history), label: 'History'),
                      ],
                    ),
            );
          },
        ),
      ),
    );
  }
}

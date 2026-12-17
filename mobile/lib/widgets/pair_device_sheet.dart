import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:mobile_scanner/mobile_scanner.dart';
import 'package:qr_flutter/qr_flutter.dart';
import '../models/transfer_models.dart';
import '../services/pairing_qr.dart';
import '../services/nearby_device_discovery.dart';

class PairDeviceSheet extends StatefulWidget {
  const PairDeviceSheet({
    super.key,
    required this.localPairCode,
    required this.localDeviceName,
    required this.pairBaseUrl,
    required this.coordinatorConnected,
    required this.nearbyCoordinators,
    required this.onlinePeers,
    required this.pairFeedback,
    required this.pairedPeers,
    this.discoveryError,
    required this.onSubmitCode,
    required this.onRegenerateCode,
    required this.onUnpairPeer,
    required this.onSelectTarget,
    required this.onUpdateCoordinatorUrl,
    required this.onScanQr,
    required this.showQrScanner,
  });

  final String localPairCode;
  final String localDeviceName;
  final String pairBaseUrl;
  final bool coordinatorConnected;
  final String? discoveryError;
  final List<NearbyCoordinator> nearbyCoordinators;
  final List<PeerDevice> onlinePeers;
  final ({String text, bool isError})? pairFeedback;
  final List<PeerDevice> pairedPeers;
  final void Function(String code, PairingMode mode) onSubmitCode;
  final VoidCallback onRegenerateCode;
  final void Function(String peerId) onUnpairPeer;
  final void Function(String peerId) onSelectTarget;
  final void Function(String url) onUpdateCoordinatorUrl;
  final Future<void> Function(String rawValue) onScanQr;
  final bool showQrScanner;

  @override
  State<PairDeviceSheet> createState() => _PairDeviceSheetState();
}

class _PairDeviceSheetState extends State<PairDeviceSheet> {
  final _codeCtrl = TextEditingController();
  late final TextEditingController _serverCtrl;
  late String _connectedServerUrl;
  PairingMode _mode = PairingMode.hotspotLan;
  bool _bleScanning = false;
  bool _scanHandled = false;

  @override
  void initState() {
    super.initState();
    _serverCtrl = TextEditingController(text: widget.pairBaseUrl);
    _connectedServerUrl = widget.pairBaseUrl;
  }

  @override
  void didUpdateWidget(covariant PairDeviceSheet oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.pairBaseUrl != widget.pairBaseUrl) {
      _connectedServerUrl = widget.pairBaseUrl;
      _serverCtrl.text = widget.pairBaseUrl;
    }
  }

  @override
  void dispose() {
    _codeCtrl.dispose();
    _serverCtrl.dispose();
    super.dispose();
  }

  Future<void> _openQrScanner() async {
    if (!widget.showQrScanner) return;
    _scanHandled = false;
    await showDialog<void>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: const Text('Scan a SageSend pairing QR'),
        content: SizedBox(
          width: 360,
          height: 360,
          child: ClipRRect(
            borderRadius: BorderRadius.circular(12),
            child: MobileScanner(
              onDetect: (capture) {
                if (_scanHandled) return;
                final value = capture.barcodes
                    .map((barcode) => barcode.rawValue)
                    .whereType<String>()
                    .firstWhere((value) => value.isNotEmpty, orElse: () => '');
                if (value.isEmpty) return;
                _scanHandled = true;
                Navigator.of(dialogContext).pop();
                unawaited(widget.onScanQr(value));
              },
            ),
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(dialogContext).pop(),
            child: const Text('Cancel'),
          ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final formatted =
        '${widget.localPairCode.substring(0, 3)} ${widget.localPairCode.substring(3)}';
    final configuredUrl =
        _connectedServerUrl.trim().replaceAll(RegExp(r'/+$'), '');
    final configuredUri = Uri.tryParse(configuredUrl);
    final serverUrl = (configuredUri != null &&
                (configuredUri.host == '127.0.0.1' ||
                    configuredUri.host == 'localhost') &&
                widget.nearbyCoordinators.isNotEmpty
            ? widget.nearbyCoordinators.first.baseUrl
            : configuredUrl)
        .replaceAll(RegExp(r'/+$'), '');
    final pairUrl = PairingQr.build(
      serverUrl: serverUrl,
      pairCode: widget.localPairCode,
      serverUrls: [
        ...widget.nearbyCoordinators.map((coordinator) => coordinator.baseUrl),
        _connectedServerUrl,
      ],
    );
    final qrIncludesCoordinator = pairUrl != widget.localPairCode;

    return Padding(
      padding: EdgeInsets.fromLTRB(
        24,
        24,
        24,
        24 + MediaQuery.of(context).viewInsets.bottom,
      ),
      child: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Text(
                  'Connect devices',
                  style: theme.textTheme.titleLarge
                      ?.copyWith(fontWeight: FontWeight.w700),
                ),
                IconButton(
                  onPressed: () => Navigator.of(context).pop(),
                  icon: const Icon(Icons.close),
                ),
              ],
            ),
            Text(
              'Turn on the phone hotspot, join it from the desktop, then open SageSend on both devices. Discovery and connection happen automatically.',
              style: theme.textTheme.bodySmall?.copyWith(
                color: theme.colorScheme.onSurface.withAlpha(178),
              ),
            ),
            const SizedBox(height: 14),
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: theme.scaffoldBackgroundColor,
                borderRadius: BorderRadius.circular(12),
                border: Border.all(color: theme.dividerColor),
              ),
              child: Row(
                children: [
                  Icon(
                    widget.coordinatorConnected
                        ? Icons.check_circle
                        : Icons.info_outline,
                    color: widget.coordinatorConnected
                        ? theme.colorScheme.primary
                        : theme.colorScheme.onSurface.withAlpha(178),
                    size: 18,
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      widget.coordinatorConnected
                          ? 'Connected to the SageSend desktop. Devices on the same hotspot will appear below and in Radar.'
                          : widget.nearbyCoordinators.isNotEmpty
                              ? 'Found ${widget.nearbyCoordinators.first.name}. Connecting automatically…'
                              : 'Waiting for the desktop. Join the phone hotspot from the desktop; SageSend will connect automatically.',
                      style: theme.textTheme.bodySmall,
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 8),

            ExpansionTile(
              tilePadding: EdgeInsets.zero,
              title:
                  const Text('Manual pairing fallback (QR, code, or server)'),
              children: [
                Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    SizedBox(
                      width: double.infinity,
                      child: SegmentedButton<PairingMode>(
                        segments: const [
                          ButtonSegment(
                            value: PairingMode.qrCode,
                            icon: Icon(Icons.qr_code_2, size: 16),
                            label: Text('QR & Code'),
                          ),
                          ButtonSegment(
                            value: PairingMode.bluetooth,
                            icon: Icon(Icons.bluetooth, size: 16),
                            label: Text('Bluetooth'),
                          ),
                          ButtonSegment(
                            value: PairingMode.hotspotLan,
                            icon: Icon(Icons.wifi_tethering, size: 16),
                            label: Text('Hotspot LAN'),
                          ),
                        ],
                        selected: {_mode},
                        onSelectionChanged: (s) =>
                            setState(() => _mode = s.first),
                      ),
                    ),
                    const SizedBox(height: 16),

                    if (_mode == PairingMode.bluetooth)
                      Container(
                        padding: const EdgeInsets.all(16),
                        decoration: BoxDecoration(
                          color: theme.scaffoldBackgroundColor,
                          borderRadius: BorderRadius.circular(14),
                          border: Border.all(color: theme.dividerColor),
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Wrap(
                              spacing: 12,
                              runSpacing: 12,
                              alignment: WrapAlignment.spaceBetween,
                              crossAxisAlignment: WrapCrossAlignment.center,
                              children: [
                                Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      'BLE Proximity Passkey (${widget.localDeviceName})',
                                      style: theme.textTheme.bodySmall,
                                    ),
                                    const SizedBox(height: 4),
                                    Text(
                                      formatted,
                                      style: theme.textTheme.headlineSmall
                                          ?.copyWith(
                                        fontWeight: FontWeight.w700,
                                        letterSpacing: 3,
                                      ),
                                    ),
                                  ],
                                ),
                                Wrap(
                                  spacing: 8,
                                  runSpacing: 8,
                                  children: [
                                    OutlinedButton.icon(
                                      onPressed: widget.onRegenerateCode,
                                      icon: const Icon(Icons.refresh, size: 16),
                                      label: const Text('New Key'),
                                    ),
                                    FilledButton.icon(
                                      onPressed: () => setState(
                                          () => _bleScanning = !_bleScanning),
                                      icon: const Icon(
                                          Icons.bluetooth_searching,
                                          size: 16),
                                      label: Text(_bleScanning
                                          ? 'Scanning BLE'
                                          : 'Scan BLE'),
                                    ),
                                  ],
                                ),
                              ],
                            ),
                            const SizedBox(height: 8),
                            Text(
                              _bleScanning
                                  ? 'Advertising BLE GATT proximity beacon via local peer discovery.'
                                  : 'Tap Scan BLE to discover nearby Bluetooth devices and verify the 6-digit passkey.',
                              style: theme.textTheme.bodySmall?.copyWith(
                                color:
                                    theme.colorScheme.onSurface.withAlpha(178),
                              ),
                            ),
                          ],
                        ),
                      )
                    else
                      Container(
                        padding: const EdgeInsets.all(16),
                        decoration: BoxDecoration(
                          color: theme.scaffoldBackgroundColor,
                          borderRadius: BorderRadius.circular(14),
                          border: Border.all(color: theme.dividerColor),
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            if (_mode == PairingMode.hotspotLan) ...[
                              Text(
                                'Join the active phone hotspot from Wi-Fi settings first. '
                                'The pairing QR connects to the SageSend service at $serverUrl '
                                '(not the hotspot gateway).',
                                style: theme.textTheme.bodySmall,
                              ),
                              const SizedBox(height: 12),
                            ],
                            if (!qrIncludesCoordinator) ...[
                              Text(
                                'This QR contains only your code. Connect to the desktop first, or scan the desktop QR to connect automatically.',
                                style: theme.textTheme.bodySmall,
                              ),
                              const SizedBox(height: 12),
                            ],
                            Wrap(
                              spacing: 16,
                              runSpacing: 14,
                              crossAxisAlignment: WrapCrossAlignment.center,
                              children: [
                                QrImageView(
                                  data: pairUrl,
                                  size: 112,
                                  eyeStyle: QrEyeStyle(
                                    eyeShape: QrEyeShape.square,
                                    color: theme.colorScheme.onSurface,
                                  ),
                                  dataModuleStyle: QrDataModuleStyle(
                                    dataModuleShape: QrDataModuleShape.square,
                                    color: theme.colorScheme.onSurface,
                                  ),
                                ),
                                Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      '${widget.localDeviceName} ${_mode == PairingMode.hotspotLan ? "hotspot code" : "code"}',
                                      style: theme.textTheme.bodySmall,
                                    ),
                                    const SizedBox(height: 4),
                                    Text(
                                      formatted,
                                      style: theme.textTheme.headlineSmall
                                          ?.copyWith(
                                        fontWeight: FontWeight.w700,
                                        letterSpacing: 3,
                                      ),
                                    ),
                                    const SizedBox(height: 10),
                                    Wrap(
                                      spacing: 8,
                                      runSpacing: 8,
                                      children: [
                                        OutlinedButton.icon(
                                          onPressed: () => Clipboard.setData(
                                              ClipboardData(
                                                  text: widget.localPairCode)),
                                          icon:
                                              const Icon(Icons.copy, size: 14),
                                          label: const Text('Copy Code'),
                                        ),
                                        OutlinedButton.icon(
                                          onPressed: () => Clipboard.setData(
                                              ClipboardData(text: pairUrl)),
                                          icon:
                                              const Icon(Icons.link, size: 14),
                                          label: const Text('Copy Link'),
                                        ),
                                        OutlinedButton.icon(
                                          onPressed: widget.onRegenerateCode,
                                          icon: const Icon(Icons.refresh,
                                              size: 14),
                                          label: const Text('New Key'),
                                        ),
                                      ],
                                    ),
                                  ],
                                ),
                              ],
                            ),
                          ],
                        ),
                      ),
                    const SizedBox(height: 18),

                    // Enter Partner Code
                    Text(
                      _mode == PairingMode.bluetooth
                          ? 'Enter nearby device\'s 6-digit BLE passkey'
                          : _mode == PairingMode.hotspotLan
                              ? 'Enter hotspot peer\'s 6-digit code'
                              : 'Enter another device\'s 6-digit code',
                      style: theme.textTheme.labelLarge
                          ?.copyWith(fontWeight: FontWeight.w600),
                    ),
                    const SizedBox(height: 8),
                    Row(
                      children: [
                        Expanded(
                          child: TextField(
                            controller: _codeCtrl,
                            keyboardType: TextInputType.number,
                            maxLength: 6,
                            decoration: InputDecoration(
                              counterText: '',
                              hintText: 'Enter 6-digit key',
                              border: OutlineInputBorder(
                                  borderRadius: BorderRadius.circular(12)),
                            ),
                          ),
                        ),
                        if (widget.showQrScanner) ...[
                          const SizedBox(width: 8),
                          OutlinedButton.icon(
                            onPressed: _openQrScanner,
                            icon: const Icon(Icons.qr_code_scanner, size: 16),
                            label: const Text('Scan QR'),
                          ),
                        ],
                        const SizedBox(width: 10),
                        FilledButton(
                          onPressed: () {
                            final digits =
                                _codeCtrl.text.replaceAll(RegExp(r'\D'), '');
                            if (digits.length == 6) {
                              widget.onSubmitCode(digits, _mode);
                              _codeCtrl.clear();
                            }
                          },
                          child: const Text('Pair Device'),
                        ),
                      ],
                    ),
                    const SizedBox(height: 18),

                    if (widget.nearbyCoordinators.isNotEmpty) ...[
                      const SizedBox(height: 12),
                      Text(
                        'Nearby SageSend desktops',
                        style: theme.textTheme.labelLarge
                            ?.copyWith(fontWeight: FontWeight.w600),
                      ),
                      const SizedBox(height: 6),
                      for (final coordinator in widget.nearbyCoordinators)
                        Container(
                          margin: const EdgeInsets.only(bottom: 6),
                          padding: const EdgeInsets.symmetric(
                              horizontal: 12, vertical: 9),
                          decoration: BoxDecoration(
                            color: theme.scaffoldBackgroundColor,
                            borderRadius: BorderRadius.circular(12),
                            border: Border.all(color: theme.dividerColor),
                          ),
                          child: Row(
                            children: [
                              const Icon(Icons.computer, size: 18),
                              const SizedBox(width: 8),
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      coordinator.name,
                                      style:
                                          theme.textTheme.bodyMedium?.copyWith(
                                        fontWeight: FontWeight.w600,
                                      ),
                                    ),
                                    Text(
                                      '${coordinator.address}:${coordinator.port}',
                                      style: theme.textTheme.bodySmall,
                                    ),
                                  ],
                                ),
                              ),
                              TextButton(
                                onPressed: () {
                                  _serverCtrl.text = coordinator.baseUrl;
                                  setState(() => _connectedServerUrl =
                                      coordinator.baseUrl);
                                  widget.onUpdateCoordinatorUrl(
                                      coordinator.baseUrl);
                                },
                                child: Text(
                                  _connectedServerUrl == coordinator.baseUrl &&
                                          widget.coordinatorConnected
                                      ? 'Connected'
                                      : 'Connect',
                                ),
                              ),
                            ],
                          ),
                        ),
                    ] else if (!widget.coordinatorConnected) ...[
                      const SizedBox(height: 8),
                      Text(
                        widget.discoveryError ??
                            'Searching for the SageSend desktop. Keep the phone hotspot on and connect the desktop to that Wi-Fi.',
                        style: theme.textTheme.bodySmall?.copyWith(
                          color: theme.colorScheme.onSurface.withAlpha(178),
                        ),
                      ),
                    ],
                    const SizedBox(height: 10),
                    Text(
                      'Manual server address',
                      style: theme.textTheme.labelLarge
                          ?.copyWith(fontWeight: FontWeight.w600),
                    ),
                    const SizedBox(height: 8),
                    Row(
                      children: [
                        Expanded(
                          child: TextField(
                            controller: _serverCtrl,
                            decoration: InputDecoration(
                              isDense: true,
                              hintText: 'http://10.0.2.2:3000',
                              border: OutlineInputBorder(
                                  borderRadius: BorderRadius.circular(12)),
                            ),
                          ),
                        ),
                        const SizedBox(width: 10),
                        OutlinedButton(
                          onPressed: () {
                            final entered = _serverCtrl.text.trim();
                            setState(() {
                              _connectedServerUrl =
                                  entered.startsWith('http://') ||
                                          entered.startsWith('https://')
                                      ? entered
                                      : 'http://$entered';
                            });
                            widget.onUpdateCoordinatorUrl(entered);
                          },
                          child: const Text('Connect'),
                        ),
                      ],
                    ),
                    const SizedBox(height: 8),
                    Text(
                      'For phone-to-PC transfers and hotspot pings, connect to the desktop LAN address shown in its Pair Devices window. Do not use 127.0.0.1 on a physical phone.',
                      style: theme.textTheme.bodySmall?.copyWith(
                        color: theme.colorScheme.onSurface.withAlpha(178),
                      ),
                    ),
                    const SizedBox(height: 8),
                    Wrap(
                      spacing: 8,
                      runSpacing: 6,
                      children: [
                        ActionChip(
                          label: const Text('Emulator · 10.0.2.2:3000'),
                          onPressed: () {
                            _serverCtrl.text = 'http://10.0.2.2:3000';
                            widget.onUpdateCoordinatorUrl(_serverCtrl.text);
                          },
                        ),
                        ActionChip(
                          label: const Text('ADB Reverse · 127.0.0.1:3000'),
                          onPressed: () {
                            _serverCtrl.text = 'http://127.0.0.1:3000';
                            widget.onUpdateCoordinatorUrl(_serverCtrl.text);
                          },
                        ),
                      ],
                    ),
                    const SizedBox(height: 16),
                  ],
                ),
              ],
            ),

            Text(
              'Available devices to pair (${widget.onlinePeers.length})',
              style: theme.textTheme.labelLarge
                  ?.copyWith(fontWeight: FontWeight.w600),
            ),
            const SizedBox(height: 8),
            if (widget.onlinePeers.isEmpty)
              Text(
                widget.coordinatorConnected
                    ? 'No unpaired devices are online yet. Open SageSend on the other device and connect it to this same server.'
                    : 'Connect to a SageSend desktop first to see devices on its network.',
                style: theme.textTheme.bodySmall?.copyWith(
                  color: theme.colorScheme.onSurface.withAlpha(166),
                ),
              )
            else
              for (final peer in widget.onlinePeers)
                Container(
                  margin: const EdgeInsets.only(bottom: 8),
                  padding:
                      const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                  decoration: BoxDecoration(
                    color: theme.scaffoldBackgroundColor,
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(color: theme.dividerColor),
                  ),
                  child: Row(
                    children: [
                      const Icon(Icons.devices, size: 18),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(peer.name, style: theme.textTheme.titleSmall),
                            Text(
                              '${peer.platform} · ${peer.ip}',
                              style: theme.textTheme.bodySmall,
                            ),
                          ],
                        ),
                      ),
                      OutlinedButton(
                        onPressed: () =>
                            widget.onSubmitCode(peer.pairCode, _mode),
                        child: const Text('Request pair'),
                      ),
                    ],
                  ),
                ),
            if (widget.pairFeedback != null) ...[
              const SizedBox(height: 4),
              Text(
                widget.pairFeedback!.text,
                style: theme.textTheme.bodySmall?.copyWith(
                  color: widget.pairFeedback!.isError
                      ? theme.colorScheme.error
                      : theme.colorScheme.primary,
                ),
              ),
            ],
            const SizedBox(height: 18),

            // Paired Devices
            Text(
              'Paired Devices (${widget.pairedPeers.length})',
              style: theme.textTheme.labelLarge
                  ?.copyWith(fontWeight: FontWeight.w600),
            ),
            const SizedBox(height: 8),
            if (widget.pairedPeers.isEmpty)
              Text(
                'No paired devices yet.',
                style: theme.textTheme.bodySmall?.copyWith(
                  color: theme.colorScheme.onSurface.withAlpha(166),
                ),
              )
            else
              for (final peer in widget.pairedPeers)
                Container(
                  margin: const EdgeInsets.only(bottom: 8),
                  padding:
                      const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                  decoration: BoxDecoration(
                    color: theme.scaffoldBackgroundColor,
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(color: theme.dividerColor),
                  ),
                  child: Row(
                    children: [
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(peer.name, style: theme.textTheme.titleSmall),
                            Text(
                              '${peer.platform} · Code ${peer.pairCode}',
                              style: theme.textTheme.bodySmall,
                            ),
                          ],
                        ),
                      ),
                      FilledButton(
                        onPressed: () {
                          widget.onSelectTarget(peer.id);
                          Navigator.of(context).pop();
                        },
                        child: const Text('Select'),
                      ),
                      const SizedBox(width: 6),
                      IconButton(
                        onPressed: () => widget.onUnpairPeer(peer.id),
                        icon: const Icon(Icons.link_off, size: 18),
                      ),
                    ],
                  ),
                ),
          ],
        ),
      ),
    );
  }
}

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:qr_flutter/qr_flutter.dart';
import '../models/transfer_models.dart';

class PairDeviceSheet extends StatefulWidget {
  const PairDeviceSheet({
    super.key,
    required this.localPairCode,
    required this.localDeviceName,
    required this.pairBaseUrl,
    required this.pairedPeers,
    required this.onSubmitCode,
    required this.onRegenerateCode,
    required this.onUnpairPeer,
    required this.onSelectTarget,
    required this.onUpdateCoordinatorUrl,
  });

  final String localPairCode;
  final String localDeviceName;
  final String pairBaseUrl;
  final List<PeerDevice> pairedPeers;
  final void Function(String code, PairingMode mode) onSubmitCode;
  final VoidCallback onRegenerateCode;
  final void Function(String peerId) onUnpairPeer;
  final void Function(String peerId) onSelectTarget;
  final void Function(String url) onUpdateCoordinatorUrl;

  @override
  State<PairDeviceSheet> createState() => _PairDeviceSheetState();
}

class _PairDeviceSheetState extends State<PairDeviceSheet> {
  final _codeCtrl = TextEditingController();
  final _hotspotCtrl = TextEditingController(text: '192.168.43.1:2001');
  final _hotspotSsidCtrl = TextEditingController(text: 'SageSend-Direct');
  final _hotspotPassCtrl = TextEditingController();
  late final TextEditingController _serverCtrl;
  late String _connectedServerUrl;
  PairingMode _mode = PairingMode.qrCode;
  bool _bleScanning = false;

  @override
  void initState() {
    super.initState();
    _serverCtrl = TextEditingController(text: widget.pairBaseUrl);
    _connectedServerUrl = widget.pairBaseUrl;
    final serverUri = Uri.tryParse(widget.pairBaseUrl);
    _hotspotCtrl.text = serverUri != null && serverUri.hasAuthority
        ? serverUri.authority
        : '127.0.0.1:3000';
  }

  @override
  void dispose() {
    _codeCtrl.dispose();
    _hotspotCtrl.dispose();
    _hotspotSsidCtrl.dispose();
    _hotspotPassCtrl.dispose();
    _serverCtrl.dispose();
    super.dispose();
  }

  String _escapeWifi(String s) =>
      s.replaceAllMapped(RegExp(r'([\\;,:"])'), (m) => '\\${m[1]}');

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final formatted = '${widget.localPairCode.substring(0, 3)} ${widget.localPairCode.substring(3)}';
    final hotspotHost = _hotspotCtrl.text.trim().isEmpty ? '192.168.43.1:2001' : _hotspotCtrl.text.trim();
    final serverUrl = _connectedServerUrl.trim().replaceAll(RegExp(r'/+$'), '');
    final pairUrl = _mode == PairingMode.hotspotLan
        ? 'http://$hotspotHost?pair=${widget.localPairCode}'
        : '$serverUrl?pair=${widget.localPairCode}';
    final ssid = _hotspotSsidCtrl.text.trim().isEmpty ? 'SageSend-Direct' : _hotspotSsidCtrl.text.trim();
    final pass = _hotspotPassCtrl.text.trim();
    final wifiQrPayload = pass.isEmpty
        ? 'WIFI:T:nopass;S:${_escapeWifi(ssid)};;'
        : 'WIFI:T:WPA;S:${_escapeWifi(ssid)};P:${_escapeWifi(pass)};;';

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
                  'Pair Sender & Receiver',
                  style: theme.textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w700),
                ),
                IconButton(
                  onPressed: () => Navigator.of(context).pop(),
                  icon: const Icon(Icons.close),
                ),
              ],
            ),
            Text(
              'Choose QR & Code, Bluetooth proximity, or Private Hotspot LAN pairing.',
              style: theme.textTheme.bodySmall?.copyWith(
                color: theme.colorScheme.onSurface.withAlpha(178),
              ),
            ),
            const SizedBox(height: 14),

            // Pairing Mode Selector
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
                onSelectionChanged: (s) => setState(() => _mode = s.first),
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
                              style: theme.textTheme.headlineSmall?.copyWith(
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
                              onPressed: () => setState(() => _bleScanning = !_bleScanning),
                              icon: const Icon(Icons.bluetooth_searching, size: 16),
                              label: Text(_bleScanning ? 'Scanning BLE' : 'Scan BLE'),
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
                        color: theme.colorScheme.onSurface.withAlpha(178),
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
                      Row(
                        children: [
                          Expanded(
                            child: TextField(
                              controller: _hotspotSsidCtrl,
                              onChanged: (_) => setState(() {}),
                              decoration: InputDecoration(
                                isDense: true,
                                labelText: 'Hotspot SSID',
                                border: OutlineInputBorder(borderRadius: BorderRadius.circular(10)),
                              ),
                            ),
                          ),
                          const SizedBox(width: 8),
                          Expanded(
                            child: TextField(
                              controller: _hotspotPassCtrl,
                              onChanged: (_) => setState(() {}),
                              decoration: InputDecoration(
                                isDense: true,
                                labelText: 'Password (optional)',
                                border: OutlineInputBorder(borderRadius: BorderRadius.circular(10)),
                              ),
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 10),
                      Text(
                        'Private Hotspot / LAN Host & Port',
                        style: theme.textTheme.labelMedium?.copyWith(fontWeight: FontWeight.w600),
                      ),
                      const SizedBox(height: 6),
                      TextField(
                        controller: _hotspotCtrl,
                        onChanged: (_) => setState(() {}),
                        decoration: InputDecoration(
                          isDense: true,
                          hintText: '192.168.43.1:2001',
                          border: OutlineInputBorder(borderRadius: BorderRadius.circular(10)),
                        ),
                      ),
                      const SizedBox(height: 12),
                    ],
                    Wrap(
                      spacing: 16,
                      runSpacing: 14,
                      crossAxisAlignment: WrapCrossAlignment.center,
                      children: [
                        if (_mode == PairingMode.hotspotLan)
                          Wrap(
                            spacing: 10,
                            runSpacing: 10,
                            children: [
                              Column(
                                children: [
                                  QrImageView(
                                    data: wifiQrPayload,
                                    size: 92,
                                    eyeStyle: QrEyeStyle(
                                      eyeShape: QrEyeShape.square,
                                      color: theme.colorScheme.onSurface,
                                    ),
                                    dataModuleStyle: QrDataModuleStyle(
                                      dataModuleShape: QrDataModuleShape.square,
                                      color: theme.colorScheme.onSurface,
                                    ),
                                  ),
                                  const SizedBox(height: 4),
                                  Text('1. Join Wi-Fi', style: theme.textTheme.labelSmall),
                                ],
                              ),
                              Column(
                                children: [
                                  QrImageView(
                                    data: pairUrl,
                                    size: 92,
                                    eyeStyle: QrEyeStyle(
                                      eyeShape: QrEyeShape.square,
                                      color: theme.colorScheme.onSurface,
                                    ),
                                    dataModuleStyle: QrDataModuleStyle(
                                      dataModuleShape: QrDataModuleShape.square,
                                      color: theme.colorScheme.onSurface,
                                    ),
                                  ),
                                  const SizedBox(height: 4),
                                  Text('2. Pair SageSend', style: theme.textTheme.labelSmall),
                                ],
                              ),
                            ],
                          )
                        else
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
                              style: theme.textTheme.headlineSmall?.copyWith(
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
                                  onPressed: () =>
                                      Clipboard.setData(ClipboardData(text: widget.localPairCode)),
                                  icon: const Icon(Icons.copy, size: 14),
                                  label: const Text('Copy Code'),
                                ),
                                OutlinedButton.icon(
                                  onPressed: () => Clipboard.setData(ClipboardData(text: pairUrl)),
                                  icon: const Icon(Icons.link, size: 14),
                                  label: const Text('Copy Link'),
                                ),
                                OutlinedButton.icon(
                                  onPressed: widget.onRegenerateCode,
                                  icon: const Icon(Icons.refresh, size: 14),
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
              style: theme.textTheme.labelLarge?.copyWith(fontWeight: FontWeight.w600),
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
                      border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
                    ),
                  ),
                ),
                const SizedBox(width: 10),
                FilledButton(
                  onPressed: () {
                    final digits = _codeCtrl.text.replaceAll(RegExp(r'\D'), '');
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

            // Coordinator / Relay Server URL
            Text(
              'Coordinator Server URL (Emulator: 10.0.2.2:3000 · LAN: Host IP)',
              style: theme.textTheme.labelLarge?.copyWith(fontWeight: FontWeight.w600),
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
                      border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
                    ),
                  ),
                ),
                const SizedBox(width: 10),
                OutlinedButton(
                  onPressed: () {
                    final entered = _serverCtrl.text.trim();
                    setState(() {
                      _connectedServerUrl =
                          entered.startsWith('http://') || entered.startsWith('https://')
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
            const SizedBox(height: 18),

            // Paired Devices
            Text(
              'Paired Devices (${widget.pairedPeers.length})',
              style: theme.textTheme.labelLarge?.copyWith(fontWeight: FontWeight.w600),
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
                  padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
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

import 'dart:math';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:qr_flutter/qr_flutter.dart';
import '../models/transfer_models.dart';
import '../services/mobile_hotspot_service.dart';
import '../services/pairing_qr.dart';

class CustomHotspotSheet extends StatefulWidget {
  const CustomHotspotSheet({
    super.key,
    required this.localDeviceId,
    required this.localDeviceName,
    required this.localPairCode,
    required this.coordinatorHostAddress,
    required this.activeTransport,
    required this.myHotspot,
    required this.sharedHotspots,
    required this.isSharingOwn,
    required this.onSaveAndShare,
    required this.onStopSharing,
    required this.onConnectToHotspot,
    required this.onStartHotspotSend,
  });

  final String localDeviceId;
  final String localDeviceName;
  final String localPairCode;
  final String coordinatorHostAddress;
  final TransportMode activeTransport;
  final CustomHotspotConfig myHotspot;
  final List<CustomHotspotConfig> sharedHotspots;
  final bool isSharingOwn;
  final void Function(CustomHotspotConfig config) onSaveAndShare;
  final VoidCallback onStopSharing;
  final Future<void> Function(CustomHotspotConfig hotspot) onConnectToHotspot;
  final void Function(
    CustomHotspotConfig config,
    TransportMode profile, {
    required bool encrypt,
    required bool bundleAsZip,
  }) onStartHotspotSend;

  @override
  State<CustomHotspotSheet> createState() => _CustomHotspotSheetState();
}

class _CustomHotspotSheetState extends State<CustomHotspotSheet> {
  int _step =
      0; // 0: Phone & Hotspot, 1: Sending Profile, 2: Connect Devices, 3: Start Sending
  late final TextEditingController _ssidController;
  late final TextEditingController _passwordController;
  late final TextEditingController _hostController;
  late HotspotSecurity _security;
  late HotspotBand _band;
  late bool _hidden;
  late bool _phoneHotspotActive;
  late TransportMode _sendingProfile;
  bool _encryptSend = false;
  bool _bundleZipSend = false;
  bool _obscurePassword = true;
  bool _detectingIp = false;
  bool _connectingHotspot = false;
  CustomHotspotConfig? _inspectingRemote;
  String? _statusMessage;

  static const _stepTitles = [
    'Phone & Hotspot',
    'Sending Profile',
    'Connect Devices',
    'Start Sending',
  ];

  @override
  void initState() {
    super.initState();
    _ssidController = TextEditingController(text: widget.myHotspot.ssid);
    _passwordController =
        TextEditingController(text: widget.myHotspot.password);
    _hostController = TextEditingController(text: widget.myHotspot.hostIp);
    _security = widget.myHotspot.security;
    _band = widget.myHotspot.band;
    _hidden = widget.myHotspot.hidden;
    _phoneHotspotActive = widget.myHotspot.phoneHotspotActive;
    _sendingProfile = widget.activeTransport;
  }

  @override
  void dispose() {
    _ssidController.dispose();
    _passwordController.dispose();
    _hostController.dispose();
    super.dispose();
  }

  String _randomSsid() {
    final rng = Random.secure();
    const hex = '0123456789ABCDEF';
    final code = List.generate(4, (_) => hex[rng.nextInt(hex.length)]).join();
    return 'SageSend-$code';
  }

  String _randomPassword() {
    final rng = Random.secure();
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
    return List.generate(12, (_) => chars[rng.nextInt(chars.length)]).join();
  }

  Future<void> _connectToRemoteHotspot(CustomHotspotConfig hotspot) async {
    if (!hotspot.phoneHotspotActive) {
      setState(() {
        _statusMessage =
            '${hotspot.ownerName} has not reported an active hotspot. Ask them to turn it on and share the profile again.';
      });
      return;
    }

    setState(() {
      _connectingHotspot = true;
      _statusMessage = 'Waiting for Android to join "${hotspot.ssid}"…';
    });
    try {
      await MobileHotspotService.connectToWifi(
        ssid: hotspot.ssid,
        password: hotspot.password,
        security: hotspot.security.wireId,
      );
      await widget.onConnectToHotspot(hotspot);
      if (mounted) {
        setState(() {
          _inspectingRemote = hotspot;
          _statusMessage =
              'Joined "${hotspot.ssid}". Reconnecting to the SageSend service…';
        });
      }
    } on PlatformException catch (error) {
      if (mounted) {
        setState(() {
          _statusMessage = error.message ?? 'Could not join "${hotspot.ssid}".';
        });
      }
    } on UnsupportedError catch (error) {
      if (mounted) setState(() => _statusMessage = error.message);
    } on StateError catch (error) {
      if (mounted) setState(() => _statusMessage = error.message);
    } finally {
      if (mounted) setState(() => _connectingHotspot = false);
    }
  }

  Future<void> _turnOnPhoneHotspotAndDetect() async {
    setState(() => _detectingIp = true);

    final nativeCreds = await MobileHotspotService.startLocalHotspot();
    if (nativeCreds != null && mounted) {
      setState(() {
        _ssidController.text = nativeCreds.ssid;
        if (nativeCreds.password.isNotEmpty) {
          _passwordController.text = nativeCreds.password;
          _security = HotspotSecurity.wpa;
        }
        if (nativeCreds.gatewayIp != null) {
          _hostController.text = widget.coordinatorHostAddress;
        }
        _phoneHotspotActive = true;
        _statusMessage = 'Started local phone hotspot "${nativeCreds.ssid}".';
        _detectingIp = false;
      });
      return;
    }

    final openedSettings = await MobileHotspotService.openHotspotSettings();
    final detected = await MobileHotspotService.detectHotspotGatewayIp();

    if (!mounted) return;
    setState(() {
      _detectingIp = false;
      _phoneHotspotActive = true;
      if (detected != null) {
        _hostController.text = widget.coordinatorHostAddress;
        _statusMessage =
            'Detected phone hotspot interface ${detected.interfaceName} (${detected.ip}). '
            'The SageSend service address is ${widget.coordinatorHostAddress}. '
            '${openedSettings ? 'Opened Phone Hotspot Settings.' : 'Confirm hotspot is active on this phone.'}';
      } else {
        _statusMessage = openedSettings
            ? 'Opened Phone Hotspot Settings. Toggle Mobile Hotspot on, then tap Next.'
            : 'Enable the phone hotspot in Settings, then tap Next. SageSend uses the desktop service address on port 3000.';
      }
    });
  }

  Future<void> _detectPhoneIpOnly() async {
    setState(() => _detectingIp = true);
    final detected = await MobileHotspotService.detectHotspotGatewayIp();
    if (!mounted) return;
    setState(() {
      _detectingIp = false;
      if (detected != null) {
        _hostController.text = widget.coordinatorHostAddress;
        _statusMessage =
            'Detected active interface ${detected.interfaceName}: ${detected.ip}. '
            'Using SageSend service at ${widget.coordinatorHostAddress}.';
      } else {
        _statusMessage =
            'No active hotspot interface detected yet. Turn on Mobile Hotspot first.';
      }
    });
  }

  CustomHotspotConfig _buildDraft({bool? overrideActive}) {
    final cleanHost = _hostController.text
        .trim()
        .replaceFirst(RegExp(r'^https?://'), '')
        .replaceFirst(RegExp(r'/+$'), '');
    return CustomHotspotConfig(
      ownerPeerId: widget.localDeviceId,
      ownerName: widget.localDeviceName,
      pairCode: widget.localPairCode,
      ssid: _ssidController.text.trim().isEmpty
          ? 'SageSend-Studio'
          : _ssidController.text.trim(),
      password:
          _security == HotspotSecurity.nopass ? '' : _passwordController.text,
      security: _security,
      hidden: _hidden,
      band: _band,
      hostIp: cleanHost.isEmpty ? widget.coordinatorHostAddress : cleanHost,
      sendingProfile: _sendingProfile,
      phoneHotspotActive: overrideActive ?? _phoneHotspotActive,
    );
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final draft = _buildDraft();
    final preview = _inspectingRemote ?? draft;
    final cleanHost = preview.hostIp
        .trim()
        .replaceFirst(RegExp(r'^https?://'), '')
        .replaceFirst(RegExp(r'/+$'), '');
    final resolvedHost =
        cleanHost.isEmpty ? widget.coordinatorHostAddress : cleanHost;
    final pairCode = preview.pairCode ?? widget.localPairCode;
    final connectUrl = PairingQr.build(
      serverUrl: resolvedHost.startsWith('http')
          ? resolvedHost
          : 'http://$resolvedHost',
      pairCode: pairCode,
    );
    final passwordValid = _security == HotspotSecurity.nopass ||
        _passwordController.text.length >= 8;
    final canAdvance = _ssidController.text.trim().isNotEmpty && passwordValid;
    final remoteHotspots = widget.sharedHotspots
        .where((h) => h.ownerPeerId != widget.localDeviceId)
        .toList();

    return SafeArea(
      child: SingleChildScrollView(
        padding: EdgeInsets.only(
          left: 24,
          right: 24,
          top: 24,
          bottom: MediaQuery.of(context).viewInsets.bottom + 24,
        ),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        'Custom Hotspot · Phone & Sending Profile',
                        style: theme.textTheme.titleLarge
                            ?.copyWith(fontWeight: FontWeight.w700),
                      ),
                      const SizedBox(height: 2),
                      Text(
                        'Step ${_step + 1} of 4 · ${_stepTitles[_step]}',
                        style: theme.textTheme.bodySmall,
                      ),
                    ],
                  ),
                ),
                IconButton(
                  onPressed: () => Navigator.of(context).pop(),
                  icon: const Icon(Icons.close),
                ),
              ],
            ),
            const SizedBox(height: 14),

            // 4-Step Interactive Section Tabs
            SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              child: Row(
                children: List.generate(_stepTitles.length, (i) {
                  final active = _step == i;
                  final blocked = i > 0 && !canAdvance;
                  return Padding(
                    padding: const EdgeInsets.only(right: 8),
                    child: ChoiceChip(
                      label: Text('${i + 1}. ${_stepTitles[i]}'),
                      selected: active,
                      onSelected:
                          blocked ? null : (_) => setState(() => _step = i),
                    ),
                  );
                }),
              ),
            ),
            const SizedBox(height: 16),

            // Step Content
            if (_step == 0)
              _buildStep1PhoneHotspot(theme, passwordValid)
            else if (_step == 1)
              _buildStep2SendingProfile(theme)
            else if (_step == 2)
              _buildStep3ConnectDevices(
                  theme, preview, connectUrl, remoteHotspots, canAdvance)
            else
              _buildStep4StartSending(theme, draft, resolvedHost, canAdvance),

            if (_statusMessage != null) ...[
              const SizedBox(height: 12),
              Text(_statusMessage!, style: theme.textTheme.bodySmall),
            ],

            const SizedBox(height: 16),
            const Divider(),
            const SizedBox(height: 10),

            // Stepper Navigation Footer
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                OutlinedButton.icon(
                  onPressed:
                      _step > 0 ? () => setState(() => _step -= 1) : null,
                  icon: const Icon(Icons.arrow_back, size: 16),
                  label: const Text('Back'),
                ),
                Text('Step ${_step + 1} / 4', style: theme.textTheme.bodySmall),
                if (_step < 3)
                  FilledButton.icon(
                    onPressed:
                        canAdvance ? () => setState(() => _step += 1) : null,
                    icon: const Icon(Icons.arrow_forward, size: 16),
                    label: Text('Next: ${_stepTitles[_step + 1]}'),
                  )
                else
                  OutlinedButton(
                    onPressed: () => Navigator.of(context).pop(),
                    child: const Text('Done'),
                  ),
              ],
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildStep1PhoneHotspot(ThemeData theme, bool passwordValid) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Container(
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(
            color: theme.scaffoldBackgroundColor,
            borderRadius: BorderRadius.circular(14),
            border: Border.all(color: theme.dividerColor),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              SwitchListTile(
                contentPadding: EdgeInsets.zero,
                title: const Text(
                  'Turn On Mobile Phone Hotspot',
                  style: TextStyle(fontWeight: FontWeight.w700, fontSize: 14),
                ),
                subtitle: Text(
                  _phoneHotspotActive
                      ? 'Hotspot active · Gateway ${_hostController.text}'
                      : 'Enable hotspot on this phone so devices connect directly',
                  style: theme.textTheme.bodySmall,
                ),
                value: _phoneHotspotActive,
                onChanged: (v) {
                  if (v) {
                    _turnOnPhoneHotspotAndDetect();
                  } else {
                    setState(() => _phoneHotspotActive = false);
                  }
                },
              ),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  OutlinedButton.icon(
                    onPressed:
                        _detectingIp ? null : _turnOnPhoneHotspotAndDetect,
                    icon: const Icon(Icons.settings_input_antenna, size: 16),
                    label: Text(_detectingIp
                        ? 'Detecting...'
                        : 'Launch Phone Settings'),
                  ),
                  OutlinedButton.icon(
                    onPressed: _detectingIp ? null : _detectPhoneIpOnly,
                    icon: const Icon(Icons.wifi_find, size: 16),
                    label: const Text('Detect Live Phone IP'),
                  ),
                ],
              ),
            ],
          ),
        ),
        const SizedBox(height: 14),
        Row(
          children: [
            Expanded(
              child: TextField(
                controller: _ssidController,
                maxLength: 32,
                decoration: const InputDecoration(
                  labelText: 'Hotspot Name (SSID)',
                  border: OutlineInputBorder(),
                  counterText: '',
                ),
                onChanged: (_) => setState(() => _inspectingRemote = null),
              ),
            ),
            const SizedBox(width: 10),
            OutlinedButton.icon(
              onPressed: () => setState(() {
                _ssidController.text = _randomSsid();
                _inspectingRemote = null;
              }),
              icon: const Icon(Icons.refresh, size: 16),
              label: const Text('Random'),
            ),
          ],
        ),
        const SizedBox(height: 12),
        Wrap(
          spacing: 12,
          runSpacing: 12,
          children: [
            SegmentedButton<HotspotSecurity>(
              segments: HotspotSecurity.values
                  .map((s) => ButtonSegment(value: s, label: Text(s.label)))
                  .toList(),
              selected: {_security},
              onSelectionChanged: (set) => setState(() {
                _security = set.first;
                _inspectingRemote = null;
              }),
            ),
            SegmentedButton<HotspotBand>(
              segments: HotspotBand.values
                  .map((b) => ButtonSegment(value: b, label: Text(b.label)))
                  .toList(),
              selected: {_band},
              onSelectionChanged: (set) => setState(() {
                _band = set.first;
                _inspectingRemote = null;
              }),
            ),
          ],
        ),
        const SizedBox(height: 12),
        if (_security != HotspotSecurity.nopass) ...[
          Row(
            children: [
              Expanded(
                child: TextField(
                  controller: _passwordController,
                  obscureText: _obscurePassword,
                  decoration: InputDecoration(
                    labelText: 'Hotspot Password (min 8 chars)',
                    border: const OutlineInputBorder(),
                    errorText:
                        passwordValid ? null : 'Minimum 8 characters required',
                    suffixIcon: IconButton(
                      onPressed: () =>
                          setState(() => _obscurePassword = !_obscurePassword),
                      icon: Icon(_obscurePassword
                          ? Icons.visibility
                          : Icons.visibility_off),
                    ),
                  ),
                  onChanged: (_) => setState(() => _inspectingRemote = null),
                ),
              ),
              const SizedBox(width: 10),
              OutlinedButton.icon(
                onPressed: () => setState(() {
                  _passwordController.text = _randomPassword();
                  _obscurePassword = false;
                  _inspectingRemote = null;
                }),
                icon: const Icon(Icons.shield_outlined, size: 16),
                label: const Text('Key'),
              ),
            ],
          ),
          const SizedBox(height: 12),
        ],
        TextField(
          controller: _hostController,
          decoration: const InputDecoration(
            labelText: 'SageSend coordinator host & port',
            hintText: '10.0.0.5:3000',
            border: OutlineInputBorder(),
          ),
          onChanged: (_) => setState(() => _inspectingRemote = null),
        ),
        const SizedBox(height: 8),
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: [
            ActionChip(
              label: const Text('Use current SageSend service'),
              onPressed: () => setState(() {
                _hostController.text = widget.coordinatorHostAddress;
                _inspectingRemote = null;
              }),
            ),
          ],
        ),
        SwitchListTile(
          contentPadding: EdgeInsets.zero,
          title: const Text('Hidden SSID broadcast'),
          value: _hidden,
          onChanged: (v) => setState(() {
            _hidden = v;
            _inspectingRemote = null;
          }),
        ),
      ],
    );
  }

  Widget _buildStep2SendingProfile(ThemeData theme) {
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: theme.scaffoldBackgroundColor,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: theme.dividerColor),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            'Choose Sending Profile',
            style: theme.textTheme.titleSmall
                ?.copyWith(fontWeight: FontWeight.w700),
          ),
          const SizedBox(height: 6),
          Text(
            'Select the transport protocol and encryption used when sending over your hotspot.',
            style: theme.textTheme.bodySmall,
          ),
          const SizedBox(height: 12),
          RadioGroup<TransportMode>(
            groupValue: _sendingProfile,
            onChanged: (mode) {
              if (mode != null) setState(() => _sendingProfile = mode);
            },
            child: Column(
              children: [
                for (final mode in TransportMode.values)
                  RadioListTile<TransportMode>(
                    contentPadding: EdgeInsets.zero,
                    value: mode,
                    title: Text(
                      mode.label,
                      style: const TextStyle(fontWeight: FontWeight.w600),
                    ),
                    subtitle: Text(mode.protocol),
                  ),
              ],
            ),
          ),
          const Divider(),
          SwitchListTile(
            contentPadding: EdgeInsets.zero,
            title: const Text('AES-256-GCM Zero-Knowledge E2EE'),
            value: _encryptSend,
            onChanged: (v) => setState(() {
              _encryptSend = v;
              if (v) _bundleZipSend = false;
            }),
          ),
          SwitchListTile(
            contentPadding: EdgeInsets.zero,
            title: const Text('Streaming .zip Bundle (multi-file)'),
            value: _bundleZipSend,
            onChanged:
                _encryptSend ? null : (v) => setState(() => _bundleZipSend = v),
          ),
        ],
      ),
    );
  }

  Widget _buildStep3ConnectDevices(
    ThemeData theme,
    CustomHotspotConfig preview,
    String connectUrl,
    List<CustomHotspotConfig> remoteHotspots,
    bool canAdvance,
  ) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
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
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Expanded(
                    child: Text(
                      _inspectingRemote != null
                          ? 'Peer Hotspot · ${_inspectingRemote!.ownerName ?? "Device"}'
                          : '2-Step Hotspot Connect (${preview.ssid})',
                      style: theme.textTheme.titleSmall
                          ?.copyWith(fontWeight: FontWeight.w700),
                    ),
                  ),
                  if (_inspectingRemote != null)
                    TextButton(
                      onPressed: () => setState(() => _inspectingRemote = null),
                      child: const Text('Back to mine'),
                    ),
                ],
              ),
              const SizedBox(height: 12),
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceEvenly,
                children: [
                  Column(
                    children: [
                      QrImageView(
                        data: preview.wifiQrPayload,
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
                      const SizedBox(height: 4),
                      Text('1. Join Wi-Fi', style: theme.textTheme.bodySmall),
                    ],
                  ),
                  Column(
                    children: [
                      QrImageView(
                        data: connectUrl,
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
                      const SizedBox(height: 4),
                      Text('2. Pair in SageSend',
                          style: theme.textTheme.bodySmall),
                    ],
                  ),
                ],
              ),
              const SizedBox(height: 12),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  FilledButton.icon(
                    onPressed: canAdvance
                        ? () {
                            final config = _buildDraft();
                            widget.onSaveAndShare(config);
                            setState(() {
                              _inspectingRemote = null;
                              _statusMessage =
                                  'Published "${config.ssid}" to both devices.';
                            });
                          }
                        : null,
                    icon: const Icon(Icons.wifi_tethering, size: 16),
                    label: Text(widget.isSharingOwn
                        ? 'Sync Updated Profile'
                        : 'Share to Devices'),
                  ),
                  OutlinedButton.icon(
                    onPressed: () {
                      Clipboard.setData(ClipboardData(
                        text:
                            'SSID: ${preview.ssid}\nSecurity: ${preview.security.label}\nPassword: ${preview.security == HotspotSecurity.nopass ? "(Open)" : preview.password}\nProfile: ${preview.sendingProfile.label}\nSageSend URL: $connectUrl',
                      ));
                      setState(() =>
                          _statusMessage = 'Copied hotspot credentials & URL.');
                    },
                    icon: const Icon(Icons.copy, size: 16),
                    label: const Text('Copy Details'),
                  ),
                  if (widget.isSharingOwn)
                    OutlinedButton.icon(
                      onPressed: () {
                        widget.onStopSharing();
                        setState(() {
                          _phoneHotspotActive = false;
                          _statusMessage = 'Stopped sharing hotspot.';
                        });
                      },
                      icon: const Icon(Icons.wifi_off, size: 16),
                      label: const Text('Stop'),
                    ),
                ],
              ),
            ],
          ),
        ),
        const SizedBox(height: 14),
        Text(
          'Custom Hotspots From Nearby Devices (${remoteHotspots.length})',
          style:
              theme.textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w700),
        ),
        const SizedBox(height: 8),
        if (remoteHotspots.isEmpty)
          Text(
            'No remote device is sharing a custom hotspot yet. Tap Share to Devices above on either device.',
            style: theme.textTheme.bodySmall,
          )
        else
          for (final hotspot in remoteHotspots)
            Container(
              margin: const EdgeInsets.only(bottom: 8),
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: theme.scaffoldBackgroundColor,
                borderRadius: BorderRadius.circular(12),
                border: Border.all(color: theme.dividerColor),
              ),
              child: Row(
                children: [
                  const Icon(Icons.wifi, size: 18),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          hotspot.ssid,
                          style: theme.textTheme.titleSmall
                              ?.copyWith(fontWeight: FontWeight.w600),
                        ),
                        Text(
                          '${hotspot.ownerName ?? "Device"} · ${hotspot.hostIp}',
                          style: theme.textTheme.bodySmall,
                        ),
                      ],
                    ),
                  ),
                  TextButton(
                    onPressed: () =>
                        setState(() => _inspectingRemote = hotspot),
                    child: const Text('QR'),
                  ),
                  FilledButton(
                    onPressed: _connectingHotspot
                        ? null
                        : () => _connectToRemoteHotspot(hotspot),
                    child: Text(_connectingHotspot ? 'Joining…' : 'Join Wi-Fi'),
                  ),
                ],
              ),
            ),
      ],
    );
  }

  Widget _buildStep4StartSending(
    ThemeData theme,
    CustomHotspotConfig draft,
    String resolvedHost,
    bool canAdvance,
  ) {
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: theme.scaffoldBackgroundColor,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: theme.dividerColor),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            'Review & Start Sending',
            style: theme.textTheme.titleSmall
                ?.copyWith(fontWeight: FontWeight.w700),
          ),
          const SizedBox(height: 10),
          ListTile(
            dense: true,
            contentPadding: EdgeInsets.zero,
            leading: const Icon(Icons.wifi_tethering),
            title: Text(draft.ssid),
            subtitle: Text(
                '$resolvedHost · ${draft.band.label} · ${draft.security.label}'),
          ),
          ListTile(
            dense: true,
            contentPadding: EdgeInsets.zero,
            leading: const Icon(Icons.tune),
            title: Text(_sendingProfile.label),
            subtitle: Text(
              _encryptSend
                  ? 'AES-256-GCM E2EE'
                  : _bundleZipSend
                      ? 'Streaming .zip Bundle'
                      : _sendingProfile.protocol,
            ),
          ),
          const SizedBox(height: 12),
          SizedBox(
            width: double.infinity,
            child: FilledButton.icon(
              onPressed: canAdvance
                  ? () {
                      final config = _buildDraft(overrideActive: true);
                      setState(() => _phoneHotspotActive = true);
                      widget.onStartHotspotSend(
                        config,
                        _sendingProfile,
                        encrypt: _encryptSend,
                        bundleAsZip: _bundleZipSend,
                      );
                    }
                  : null,
              icon: const Icon(Icons.send, size: 18),
              label: const Text('Turn On Hotspot & Start Sending'),
            ),
          ),
          const SizedBox(height: 8),
          SizedBox(
            width: double.infinity,
            child: OutlinedButton.icon(
              onPressed: canAdvance
                  ? () {
                      final config = _buildDraft(overrideActive: true);
                      widget.onSaveAndShare(config);
                      setState(() {
                        _phoneHotspotActive = true;
                        _statusMessage = 'Saved & shared "${config.ssid}".';
                      });
                    }
                  : null,
              icon: const Icon(Icons.wifi_tethering, size: 18),
              label: const Text('Save & Share Without Sending'),
            ),
          ),
        ],
      ),
    );
  }
}

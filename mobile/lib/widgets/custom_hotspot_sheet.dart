import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:qr_flutter/qr_flutter.dart';
import '../models/transfer_models.dart';
import '../services/mobile_hotspot_service.dart';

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
    required this.coordinatorConnected,
    required this.onSaveAndShare,
    required this.onStopSharing,
    required this.onConnectToHotspot,
  });

  final String localDeviceId;
  final String localDeviceName;
  final String localPairCode;
  final String coordinatorHostAddress;
  final TransportMode activeTransport;
  final CustomHotspotConfig myHotspot;
  final List<CustomHotspotConfig> sharedHotspots;
  final bool isSharingOwn;
  final bool coordinatorConnected;
  final Future<void> Function(CustomHotspotConfig config) onSaveAndShare;
  final Future<void> Function() onStopSharing;
  final Future<void> Function(CustomHotspotConfig hotspot) onConnectToHotspot;
  @override
  State<CustomHotspotSheet> createState() => _CustomHotspotSheetState();
}

class _CustomHotspotSheetState extends State<CustomHotspotSheet> {
  int _step = 0;
  late final TextEditingController _ssidController;
  late final TextEditingController _passwordController;
  late HotspotSecurity _security;
  late bool _phoneHotspotActive;
  bool _obscurePassword = true;
  bool _detectingIp = false;
  bool _connectingHotspot = false;
  CustomHotspotConfig? _inspectingRemote;
  String? _statusMessage;

  static const _stepTitles = ['My Wi-Fi', 'Connect Devices'];

  @override
  void initState() {
    super.initState();
    _ssidController = TextEditingController(text: widget.myHotspot.ssid);
    _passwordController =
        TextEditingController(text: widget.myHotspot.password);
    _security = widget.myHotspot.security;
    _phoneHotspotActive = widget.myHotspot.phoneHotspotActive;
  }

  @override
  void didUpdateWidget(covariant CustomHotspotSheet oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.myHotspot.phoneHotspotActive !=
        widget.myHotspot.phoneHotspotActive) {
      _phoneHotspotActive = widget.myHotspot.phoneHotspotActive;
    }
    if (_ssidController.text.trim().isEmpty &&
        widget.myHotspot.ssid.trim().isNotEmpty) {
      _ssidController.text = widget.myHotspot.ssid;
    }
  }

  @override
  void dispose() {
    _ssidController.dispose();
    _passwordController.dispose();
    super.dispose();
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

    final openedSettings = await MobileHotspotService.openHotspotSettings();
    if (openedSettings) {
      if (!mounted) return;
      setState(() {
        _detectingIp = false;
        _statusMessage =
            'Turn on Personal Hotspot in system settings, then return to SageSend. The app will detect it.';
      });
      return;
    }

    final nativeCreds = await MobileHotspotService.startLocalHotspot();
    if (nativeCreds != null && mounted) {
      setState(() {
        _ssidController.text = nativeCreds.ssid;
        if (nativeCreds.password.isNotEmpty) {
          _passwordController.text = nativeCreds.password;
          _security = HotspotSecurity.wpa;
        }
        _phoneHotspotActive = true;
        _statusMessage =
            'Started "${nativeCreds.ssid}". Check that both devices join this Wi-Fi.';
        _detectingIp = false;
      });
      return;
    }

    final detected = await MobileHotspotService.detectHotspotGatewayIp();

    if (!mounted) return;
    setState(() {
      _detectingIp = false;
      _phoneHotspotActive = false;
      if (detected != null) {
        _statusMessage =
            'Detected phone hotspot interface ${detected.interfaceName} (${detected.ip}). '
            'Confirm hotspot is active on this phone.';
      } else {
        _statusMessage =
            'Turn on the hotspot in phone settings, then enter its exact name and password here.';
      }
    });
  }

  CustomHotspotConfig _buildDraft() {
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
      hidden: widget.myHotspot.hidden,
      band: widget.myHotspot.band,
      hostIp: widget.coordinatorHostAddress,
      sendingProfile: widget.activeTransport,
      phoneHotspotActive: _phoneHotspotActive,
    );
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final draft = _buildDraft();
    final preview = _inspectingRemote ?? draft;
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
                        'Share a Wi-Fi hotspot',
                        style: theme.textTheme.titleLarge
                            ?.copyWith(fontWeight: FontWeight.w700),
                      ),
                      const SizedBox(height: 2),
                      Text(
                        'Step ${_step + 1} of 2 · ${_stepTitles[_step]}',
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

            // Two clear actions: share this hotspot or connect to a shared one.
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
            else
              _buildStep3ConnectDevices(
                  theme, preview, remoteHotspots, canAdvance),

            if (_statusMessage != null) ...[
              const SizedBox(height: 12),
              Text(_statusMessage!, style: theme.textTheme.bodySmall),
            ],

            const SizedBox(height: 16),
            const Divider(),
            const SizedBox(height: 10),

            // Step navigation
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                OutlinedButton.icon(
                  onPressed: _step > 0 ? () => setState(() => _step = 0) : null,
                  icon: const Icon(Icons.arrow_back, size: 16),
                  label: const Text('Back'),
                ),
                Text('Step ${_step + 1} / 2', style: theme.textTheme.bodySmall),
                if (_step == 0)
                  FilledButton.icon(
                    onPressed:
                        canAdvance ? () => setState(() => _step = 1) : null,
                    icon: const Icon(Icons.arrow_forward, size: 16),
                    label: const Text('Next: Connect Devices'),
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
                  'I turned on the phone hotspot',
                  style: TextStyle(fontWeight: FontWeight.w700, fontSize: 14),
                ),
                subtitle: Text(
                  _phoneHotspotActive
                      ? 'Confirmed. These details will be shared with the other device.'
                      : 'Turn it on in phone settings, then confirm here.',
                  style: theme.textTheme.bodySmall,
                ),
                value: _phoneHotspotActive,
                onChanged: (v) => setState(() => _phoneHotspotActive = v),
              ),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  OutlinedButton.icon(
                    onPressed:
                        _detectingIp ? null : _turnOnPhoneHotspotAndDetect,
                    icon: const Icon(Icons.settings_input_antenna, size: 16),
                    label: Text(
                      _detectingIp
                          ? 'Opening settings...'
                          : 'Open phone Hotspot Settings',
                    ),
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
                  labelText: 'Exact Wi-Fi name',
                  border: OutlineInputBorder(),
                  counterText: '',
                ),
                onChanged: (_) => setState(() => _inspectingRemote = null),
              ),
            ),
            const SizedBox(width: 10),
          ],
        ),
        const SizedBox(height: 12),
        DropdownButtonFormField<HotspotSecurity>(
          initialValue: _security,
          decoration: const InputDecoration(
            labelText: 'Hotspot security',
            border: OutlineInputBorder(),
          ),
          items: HotspotSecurity.values
              .map(
                (security) => DropdownMenuItem(
                  value: security,
                  child: Text(security.label),
                ),
              )
              .toList(),
          onChanged: (security) {
            if (security != null) {
              setState(() {
                _security = security;
                _inspectingRemote = null;
              });
            }
          },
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
                    labelText: 'Wi-Fi password',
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
            ],
          ),
          const SizedBox(height: 12),
        ],
        Text(
          'Use the exact name and password shown in your phone hotspot settings. SageSend shares those details; it does not change your Wi-Fi settings. After sharing, both devices still need to join the same network and pair in SageSend.',
          style: theme.textTheme.bodySmall,
        ),
      ],
    );
  }

  Widget _buildStep3ConnectDevices(
    ThemeData theme,
    CustomHotspotConfig preview,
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
                          : 'Share Wi-Fi details',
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
              Center(
                child: QrImageView(
                  data: preview.wifiQrPayload,
                  size: 160,
                  eyeStyle: QrEyeStyle(
                    eyeShape: QrEyeShape.square,
                    color: theme.colorScheme.onSurface,
                  ),
                  dataModuleStyle: QrDataModuleStyle(
                    dataModuleShape: QrDataModuleShape.square,
                    color: theme.colorScheme.onSurface,
                  ),
                ),
              ),
              const SizedBox(height: 6),
              Center(
                child: Text(
                  'Wi-Fi QR · scan with the phone camera or Wi-Fi settings',
                  textAlign: TextAlign.center,
                  style: theme.textTheme.bodySmall,
                ),
              ),
              const SizedBox(height: 6),
              Text(
                'Pairing is separate: open Pair Devices and scan the SageSend pairing QR there.',
                style: theme.textTheme.bodySmall,
              ),
              const SizedBox(height: 12),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  FilledButton.icon(
                    onPressed: canAdvance
                        ? () async {
                            final config = _buildDraft();
                            try {
                              await widget.onSaveAndShare(config);
                              if (!mounted) return;
                              setState(() {
                                _inspectingRemote = null;
                                _statusMessage =
                                    'Published "${config.ssid}" to the SageSend coordinator.';
                              });
                            } catch (error) {
                              if (mounted) {
                                setState(
                                    () => _statusMessage = error.toString());
                              }
                            }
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
                            'SSID: ${preview.ssid}\nSecurity: ${preview.security.label}\nPassword: ${preview.security == HotspotSecurity.nopass ? "(Open)" : preview.password}',
                      ));
                      setState(() =>
                          _statusMessage = 'Copied Wi-Fi name and password.');
                    },
                    icon: const Icon(Icons.copy, size: 16),
                    label: const Text('Copy Wi-Fi details'),
                  ),
                  if (widget.isSharingOwn)
                    OutlinedButton.icon(
                      onPressed: () async {
                        try {
                          await widget.onStopSharing();
                          if (!mounted) return;
                          setState(() {
                            _statusMessage =
                                'Stopped sharing the profile. Your phone hotspot remains on.';
                          });
                        } catch (error) {
                          if (mounted) {
                            setState(() => _statusMessage = error.toString());
                          }
                        }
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
          'Shared Wi-Fi profiles (${remoteHotspots.length})',
          style:
              theme.textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w700),
        ),
        const SizedBox(height: 8),
        if (remoteHotspots.isEmpty)
          Text(
            widget.coordinatorConnected
                ? 'No profiles shared yet. Both devices must be connected to the same SageSend server before profiles appear here.'
                : 'Desktop coordinator is not connected. Join the desktop to this phone hotspot and keep SageSend open on both devices before sharing. The phone hotspot IP is not the desktop coordinator address.',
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
}

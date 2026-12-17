import 'dart:async';
import 'dart:io';
import 'package:flutter/services.dart';

class DetectedHotspotInterface {
  const DetectedHotspotInterface({
    required this.ip,
    required this.interfaceName,
    required this.isLikelyHotspot,
  });

  final String ip;
  final String interfaceName;
  final bool isLikelyHotspot;
}

class NativeHotspotCredentials {
  const NativeHotspotCredentials({
    required this.ssid,
    required this.password,
    this.gatewayIp,
  });

  final String ssid;
  final String password;
  final String? gatewayIp;
}

class HotspotSystemStatus {
  const HotspotSystemStatus({
    required this.active,
    this.ssid,
    this.ip,
    this.interfaceName,
  });

  final bool active;
  final String? ssid;
  final String? ip;
  final String? interfaceName;

  int get defaultPort {
    final addr = ip ?? '';
    if (addr.startsWith('172.20.10.')) return 2006;
    if (addr.startsWith('192.168.137.')) return 2024;
    return 2001;
  }
}

/// Interfaces with Android/iOS system Hotspot / Tethering settings and polls
/// live phone network interfaces (`ap0`, `swlan0`, `bridge100`, `192.168.43.*`, `172.20.10.*`)
/// so enabling hotspot in Phone System Settings pings the app and peers immediately.
class MobileHotspotService {
  static const _channel = MethodChannel('com.sagesend/hotspot');

  /// Opens the mobile OS Hotspot / Tethering settings screen when native plugin code is wired.
  static Future<bool> openHotspotSettings() async {
    try {
      final result = await _channel.invokeMethod<bool>('openHotspotSettings');
      return result ?? false;
    } catch (_) {
      return false;
    }
  }

  /// Requests Android LocalOnlyHotspot credentials when supported on device.
  static Future<NativeHotspotCredentials?> startLocalHotspot() async {
    try {
      final map =
          await _channel.invokeMapMethod<String, dynamic>('startLocalHotspot');
      if (map == null || map['ssid'] == null) return null;
      return NativeHotspotCredentials(
        ssid: map['ssid'] as String,
        password: map['password'] as String? ?? '',
        gatewayIp: map['gatewayIp'] as String?,
      );
    } catch (_) {
      return null;
    }
  }

  static Future<void> connectToWifi({
    required String ssid,
    required String password,
    required String security,
  }) async {
    if (!Platform.isAndroid) {
      throw UnsupportedError(
        'Use your device Wi-Fi settings to join this hotspot, then return to SageSend.',
      );
    }

    final connected = await _channel.invokeMethod<bool>(
      'connectToWifi',
      {'ssid': ssid, 'password': password, 'security': security},
    );
    if (connected != true) {
      throw StateError('Android did not confirm the Wi-Fi connection.');
    }
  }

  /// Scans active IPv4 interfaces on the device to detect a running phone hotspot gateway IP.
  static Future<DetectedHotspotInterface?> detectHotspotGatewayIp() async {
    try {
      final interfaces = await NetworkInterface.list(
        type: InternetAddressType.IPv4,
        includeLoopback: false,
      );

      DetectedHotspotInterface? fallback;
      for (final iface in interfaces) {
        final lowerName = iface.name.toLowerCase();
        final isHotspotIface = RegExp(
          r'^(ap\d*|softap\d*|swlan\d*|bridge\d*|rndis\d*|tether\d*)$',
        ).hasMatch(lowerName);

        for (final addr in iface.addresses) {
          final ip = addr.address;
          final isHotspotGateway = ip == '192.168.43.1' ||
              ip == '172.20.10.1' ||
              ip == '192.168.137.1';

          if (isHotspotIface || isHotspotGateway) {
            return DetectedHotspotInterface(
              ip: ip,
              interfaceName: iface.name,
              isLikelyHotspot: true,
            );
          }
          fallback ??= DetectedHotspotInterface(
            ip: ip,
            interfaceName: iface.name,
            isLikelyHotspot: false,
          );
        }
      }
      return fallback;
    } catch (_) {
      return null;
    }
  }

  /// Checks native Android/iOS tethering status plus live network interfaces.
  static Future<HotspotSystemStatus> getSystemHotspotStatus({
    required String fallbackSsid,
  }) async {
    try {
      final nativeMap =
          await _channel.invokeMapMethod<String, dynamic>('getHotspotStatus');
      if (nativeMap != null && nativeMap['active'] == true) {
        return HotspotSystemStatus(
          active: true,
          ssid: (nativeMap['ssid'] as String?)?.trim().isNotEmpty == true
              ? nativeMap['ssid'] as String
              : fallbackSsid,
          ip: nativeMap['ip'] as String?,
          interfaceName: nativeMap['interfaceName'] as String?,
        );
      }
    } catch (_) {
      // Native channel not registered in pure Dart / desktop builds
    }

    final detected = await detectHotspotGatewayIp();
    if (detected != null && detected.isLikelyHotspot) {
      return HotspotSystemStatus(
        active: true,
        ssid: fallbackSsid,
        ip: detected.ip,
        interfaceName: detected.interfaceName,
      );
    }

    return const HotspotSystemStatus(active: false);
  }

  /// Polls for system-level hotspot toggles (e.g. turned on from Android/iOS Settings outside app).
  static Stream<HotspotSystemStatus> watchSystemHotspot({
    required String fallbackSsid,
    Duration interval = const Duration(seconds: 3),
  }) async* {
    bool? lastActive;
    String? lastIp;
    String? lastSsid;

    while (true) {
      final status = await getSystemHotspotStatus(fallbackSsid: fallbackSsid);
      final changed = lastActive != status.active ||
          (status.active && (lastIp != status.ip || lastSsid != status.ssid));
      if (changed && !(lastActive == null && !status.active)) {
        lastActive = status.active;
        lastIp = status.ip;
        lastSsid = status.ssid;
        yield status;
      } else {
        lastActive ??= status.active;
      }
      await Future<void>.delayed(interval);
    }
  }
}

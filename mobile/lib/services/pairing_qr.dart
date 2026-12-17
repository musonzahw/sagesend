class PairingQrData {
  const PairingQrData({required this.code, this.serverUrls = const []});

  final String code;
  final List<String> serverUrls;

  String? get serverUrl => serverUrls.isEmpty ? null : serverUrls.first;
}

class PairingQr {
  static String build({
    required String serverUrl,
    required String pairCode,
    Iterable<String>? serverUrls,
  }) {
    final coordinatorUrls = (serverUrls ?? [serverUrl])
        .map(_coordinatorOrigin)
        .whereType<String>()
        .toSet()
        .toList();
    if (!RegExp(r'^\d{6}$').hasMatch(pairCode)) {
      return pairCode;
    }

    return Uri(
      scheme: 'sagesend',
      host: 'pair',
      queryParameters: {
        if (coordinatorUrls.isNotEmpty) 'server': coordinatorUrls,
        'code': pairCode,
      },
    ).toString();
  }

  static PairingQrData? parse(String rawValue) {
    final value = rawValue.trim();
    if (RegExp(r'^\d{6}$').hasMatch(value)) {
      return PairingQrData(code: value);
    }

    final uri = Uri.tryParse(value);
    if (uri == null) return null;

    if (uri.scheme == 'sagesend' && uri.host == 'pair') {
      final code = uri.queryParameters['code'] ?? '';
      if (!RegExp(r'^\d{6}$').hasMatch(code)) return null;
      return PairingQrData(
        code: code,
        serverUrls: uri.queryParametersAll['server']
                ?.map(_coordinatorOrigin)
                .whereType<String>()
                .toSet()
                .toList() ??
            const [],
      );
    }

    final code = uri.queryParameters['pair'] ?? '';
    if (!RegExp(r'^\d{6}$').hasMatch(code)) return null;
    return PairingQrData(
      code: code,
      serverUrls: [
        if (_coordinatorOrigin(value) case final server?) server,
      ],
    );
  }

  static String? _coordinatorOrigin(String value) {
    final uri = Uri.tryParse(value);
    if (uri == null ||
        (uri.scheme != 'http' && uri.scheme != 'https') ||
        uri.host.isEmpty ||
        uri.userInfo.isNotEmpty ||
        uri.host == 'localhost' ||
        uri.host == '127.0.0.1' ||
        uri.host == '::1') {
      return null;
    }
    final port = uri.hasPort ? uri.port : 3000;
    if (_isLegacyGateway(uri.host, port)) return null;

    return Uri(
      scheme: uri.scheme,
      host: uri.host,
      port: port,
    ).toString();
  }

  static bool _isLegacyGateway(String host, int port) =>
      (host == '192.168.43.1' && port == 2001) ||
      (host == '172.20.10.1' && port == 2006) ||
      (host == '192.168.137.1' && port == 2024);
}

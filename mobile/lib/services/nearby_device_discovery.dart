import 'dart:async';
import 'dart:convert';
import 'dart:io';

class NearbyCoordinator {
  const NearbyCoordinator({
    required this.id,
    required this.name,
    required this.address,
    required this.port,
  });

  final String id;
  final String name;
  final String address;
  final int port;

  String get baseUrl => 'http://$address:$port';
}

class NearbyDeviceDiscovery {
  static const _multicastAddress = '224.0.0.167';
  static const _discoveryPort = 53318;
  static const _announcementTtl = Duration(seconds: 12);
  static const _probeInterval = Duration(seconds: 3);

  final _devicesController =
      StreamController<List<NearbyCoordinator>>.broadcast();
  final Map<String, ({NearbyCoordinator device, DateTime lastSeen})> _devices =
      {};
  RawDatagramSocket? _socket;
  Timer? _probeTimer;
  Timer? _pruneTimer;

  Stream<List<NearbyCoordinator>> get devices => _devicesController.stream;

  Future<void> start() async {
    if (_socket != null) return;

    final socket = await RawDatagramSocket.bind(
      InternetAddress.anyIPv4,
      _discoveryPort,
      reuseAddress: true,
      reusePort: true,
    );
    _socket = socket;
    var configured = false;
    try {
      socket.joinMulticast(InternetAddress(_multicastAddress));
      socket.multicastHops = 1;
      socket.broadcastEnabled = true;
      socket.listen(
        _handleSocketEvent,
        onError: _devicesController.addError,
        onDone: _clearDevices,
        cancelOnError: false,
      );
      configured = true;
    } finally {
      if (!configured) {
        socket.close();
        _socket = null;
      }
    }

    _probeTimer = Timer.periodic(_probeInterval, (_) => _sendProbe());
    _pruneTimer = Timer.periodic(
      const Duration(seconds: 3),
      (_) => _removeStaleDevices(),
    );
    _sendProbe();
  }

  void _sendProbe() {
    final socket = _socket;
    if (socket == null) return;
    final payload = utf8.encode(
      jsonEncode({'app': 'sagesend', 'type': 'discover', 'version': 1}),
    );
    socket.send(
      payload,
      InternetAddress(_multicastAddress),
      _discoveryPort,
    );
  }

  void _handleSocketEvent(RawSocketEvent event) {
    if (event != RawSocketEvent.read) return;
    final socket = _socket;
    if (socket == null) return;

    Datagram? datagram;
    while ((datagram = socket.receive()) != null) {
      try {
        final decoded = jsonDecode(utf8.decode(datagram!.data));
        if (decoded is! Map<String, dynamic> ||
            decoded['app'] != 'sagesend' ||
            decoded['type'] != 'announce' ||
            decoded['version'] != 1) {
          continue;
        }

        final id = decoded['id'];
        final name = decoded['name'];
        final port = decoded['port'];
        final address = datagram.address.address;
        final parsedAddress = InternetAddress.tryParse(address);
        if (id is! String ||
            id.isEmpty ||
            name is! String ||
            port is! int ||
            port < 1 ||
            port > 65535 ||
            parsedAddress == null ||
            parsedAddress.isLoopback ||
            parsedAddress.isLinkLocal) {
          continue;
        }

        final device = NearbyCoordinator(
          id: id,
          name: name,
          address: address,
          port: port,
        );
        _devices[id] = (device: device, lastSeen: DateTime.now());
        _publishDevices();
      } on FormatException {
        continue;
      } on TypeError {
        continue;
      }
    }
  }

  void _removeStaleDevices() {
    final cutoff = DateTime.now().subtract(_announcementTtl);
    final staleIds = _devices.entries
        .where((entry) => entry.value.lastSeen.isBefore(cutoff))
        .map((entry) => entry.key)
        .toList();
    if (staleIds.isEmpty) return;
    for (final id in staleIds) {
      _devices.remove(id);
    }
    _publishDevices();
  }

  void _publishDevices() {
    final sorted = _devices.values.map((entry) => entry.device).toList()
      ..sort((a, b) => a.name.toLowerCase().compareTo(b.name.toLowerCase()));
    _devicesController.add(sorted);
  }

  void _clearDevices() {
    _devices.clear();
    _publishDevices();
  }

  Future<void> dispose() async {
    _probeTimer?.cancel();
    _pruneTimer?.cancel();
    _probeTimer = null;
    _pruneTimer = null;
    _socket?.close();
    _socket = null;
    await _devicesController.close();
  }
}

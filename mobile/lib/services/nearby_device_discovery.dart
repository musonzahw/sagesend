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
  List<NetworkInterface> _interfaces = const [];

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
      final interfaces = await NetworkInterface.list(
        type: InternetAddressType.IPv4,
        includeLoopback: false,
      );
      final usableInterfaces = interfaces
          .where(
            (interface) => interface.addresses.any(
              (address) => !address.isLoopback && !address.isLinkLocal,
            ),
          )
          .toList();
      final joinedInterfaces = <NetworkInterface>[];
      for (final interface in usableInterfaces) {
        try {
          socket.joinMulticast(
            InternetAddress(_multicastAddress),
            interface,
          );
          joinedInterfaces.add(interface);
        } on SocketException {
          continue;
        }
      }
      if (joinedInterfaces.isEmpty) {
        socket.joinMulticast(InternetAddress(_multicastAddress));
      } else {
        _interfaces = joinedInterfaces;
      }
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

    _probeTimer = Timer.periodic(
      _probeInterval,
      (_) => unawaited(_sendProbe()),
    );
    _pruneTimer = Timer.periodic(
      const Duration(seconds: 3),
      (_) => _removeStaleDevices(),
    );
    unawaited(_sendProbe());
  }

  Future<void> _sendProbe() async {
    final socket = _socket;
    if (socket == null) return;
    final payload = utf8.encode(
      jsonEncode({'app': 'sagesend', 'type': 'discover', 'version': 1}),
    );
    if (_interfaces.isEmpty) {
      socket.send(payload, InternetAddress(_multicastAddress), _discoveryPort);
      return;
    }

    var sent = 0;
    for (final interface in _interfaces) {
      for (final address in interface.addresses) {
        if (address.type != InternetAddressType.IPv4 ||
            address.isLoopback ||
            address.isLinkLocal) {
          continue;
        }
        RawDatagramSocket? sender;
        try {
          sender = await RawDatagramSocket.bind(address, 0);
          sender.multicastHops = 1;
          sender.broadcastEnabled = true;
          sender.send(
            payload,
            InternetAddress(_multicastAddress),
            _discoveryPort,
          );
          sent++;
          sender.send(
            payload,
            InternetAddress('255.255.255.255'),
            _discoveryPort,
          );
        } on SocketException {
          continue;
        } finally {
          sender?.close();
        }
      }
    }
    if (sent == 0) {
      socket.send(payload, InternetAddress(_multicastAddress), _discoveryPort);
    }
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
    _interfaces = const [];
    await _devicesController.close();
  }
}

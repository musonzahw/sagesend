import 'package:flutter_test/flutter_test.dart';
import 'package:sagesend/models/transfer_models.dart';
import 'package:sagesend/services/transfer_engine_client.dart';

void main() {
  group('TransferEngineClient.isLoopbackUrl', () {
    test('recognizes IPv4 and hostname loopback URLs', () {
      expect(
        TransferEngineClient.isLoopbackUrl('http://127.0.0.1:3000'),
        isTrue,
      );
      expect(
        TransferEngineClient.isLoopbackUrl('http://localhost:3000'),
        isTrue,
      );
    });

    test('recognizes IPv6 loopback and accepts LAN URLs', () {
      expect(
        TransferEngineClient.isLoopbackUrl('http://[::1]:3000'),
        isTrue,
      );
      expect(
        TransferEngineClient.isLoopbackUrl('http://192.168.1.20:3000'),
        isFalse,
      );
    });

    test('does not use loopback as a remote coordinator candidate', () async {
      final coordinator = await TransferEngineClient().findReachableCoordinator(
        ['http://127.0.0.1:3000'],
        allowLoopback: false,
      );
      expect(coordinator, isNull);
    });

    test('does not expose a loopback coordinator as a shareable host', () {
      expect(
        TransferEngineClient().nonLoopbackCoordinatorHostAddress,
        isNull,
      );
      expect(
        TransferEngineClient(
          coordinatorBaseUrl: 'http://192.168.1.20:3000',
        ).nonLoopbackCoordinatorHostAddress,
        '192.168.1.20:3000',
      );
    });

    test('refuses hotspot requests to a loopback coordinator when remote', () {
      final client = TransferEngineClient();
      const hotspot = CustomHotspotConfig(ssid: 'Phone hotspot', password: '');

      expect(
        client.publishHotspot(hotspot, allowLoopback: false),
        throwsA(isA<StateError>()),
      );
      expect(
        client.clearHotspot('phone', allowLoopback: false),
        throwsA(isA<StateError>()),
      );
    });
  });
}

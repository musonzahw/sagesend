import 'package:flutter_test/flutter_test.dart';
import 'package:sagesend/services/pairing_qr.dart';

void main() {
  group('PairingQr', () {
    test('builds an app pairing link with the coordinator and pair code', () {
      expect(
        PairingQr.build(
          serverUrl: 'http://192.168.1.20:3000/',
          pairCode: '123456',
        ),
        'sagesend://pair?server=http%3A%2F%2F192.168.1.20%3A3000&code=123456',
      );
    });

    test('extracts the code and coordinator from an app pairing link', () {
      final parsed = PairingQr.parse(
        'sagesend://pair?server=http%3A%2F%2F192.168.1.20%3A3000&code=123456',
      );
      expect(parsed?.code, '123456');
      expect(parsed?.serverUrl, 'http://192.168.1.20:3000');
    });

    test('keeps multiple coordinator addresses in the pairing QR', () {
      final parsed = PairingQr.parse(
        'sagesend://pair?server=http%3A%2F%2F192.168.1.20%3A3000'
        '&server=http%3A%2F%2F10.0.0.12%3A3000&code=123456',
      );
      expect(
        parsed?.serverUrls,
        ['http://192.168.1.20:3000', 'http://10.0.0.12:3000'],
      );
    });

    test('uses the SageSend service port when a coordinator has no port', () {
      expect(
        PairingQr.build(
          serverUrl: 'http://192.168.1.20',
          pairCode: '123456',
        ),
        'sagesend://pair?server=http%3A%2F%2F192.168.1.20%3A3000&code=123456',
      );
    });

    test('does not treat a legacy hotspot gateway as a coordinator', () {
      final parsed = PairingQr.parse('http://192.168.43.1:2001/?pair=123456');
      expect(parsed?.code, '123456');
      expect(
        parsed?.serverUrl,
        isNull,
      );
    });

    test('rejects malformed pairing codes', () {
      expect(PairingQr.parse('http://192.168.1.20:3000/?pair=12'), isNull);
    });
  });
}

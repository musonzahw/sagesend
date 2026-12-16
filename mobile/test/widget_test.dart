import 'package:flutter_test/flutter_test.dart';

import 'package:sagesend/main.dart';

void main() {
  testWidgets('SageSend opens the transfer screen', (WidgetTester tester) async {
    await tester.pumpWidget(const SageSendApp());

    expect(find.text('SageSend'), findsOneWidget);
    expect(find.text('Nearby Radar'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });
}

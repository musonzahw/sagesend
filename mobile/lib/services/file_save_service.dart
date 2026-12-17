import 'dart:io';

import 'package:flutter/services.dart';

class FileSaveService {
  static const _channel = MethodChannel('com.sagesend/hotspot');

  static Future<String?> saveUrlToPickedFolder({
    required String url,
    required String fileName,
  }) {
    if (!Platform.isAndroid) {
      throw UnsupportedError(
        'Choose-folder downloads are currently supported on Android.',
      );
    }

    return _channel.invokeMethod<String>(
      'saveUrlToPickedFolder',
      {'url': url, 'fileName': fileName},
    );
  }
}

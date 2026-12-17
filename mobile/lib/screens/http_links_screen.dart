import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:qr_flutter/qr_flutter.dart';
import '../models/transfer_models.dart';

class HttpLinksScreen extends StatelessWidget {
  const HttpLinksScreen({
    super.key,
    required this.links,
    required this.onSaveLink,
    required this.showSaveButton,
  });

  final List<ShareLinkItem> links;
  final ValueChanged<ShareLinkItem> onSaveLink;
  final bool showSaveButton;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);

    if (links.isEmpty) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Text(
            'No active local HTTP links yet. Stream a file in Transfer to generate a scannable URL.',
            textAlign: TextAlign.center,
            style: theme.textTheme.bodyMedium,
          ),
        ),
      );
    }

    return ListView.separated(
      padding: const EdgeInsets.all(24),
      itemCount: links.length,
      separatorBuilder: (_, __) => const SizedBox(height: 12),
      itemBuilder: (context, index) {
        final item = links[index];
        return Container(
          padding: const EdgeInsets.all(16),
          decoration: BoxDecoration(
            color: theme.colorScheme.surface,
            borderRadius: BorderRadius.circular(14),
            border: Border.all(color: theme.dividerColor),
          ),
          child: Row(
            children: [
              QrImageView(
                data: item.url,
                size: 96,
                eyeStyle: QrEyeStyle(
                  eyeShape: QrEyeShape.square,
                  color: theme.colorScheme.onSurface,
                ),
                dataModuleStyle: QrDataModuleStyle(
                  dataModuleShape: QrDataModuleShape.square,
                  color: theme.colorScheme.onSurface,
                ),
              ),
              const SizedBox(width: 16),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(item.fileName,
                        style: theme.textTheme.titleSmall
                            ?.copyWith(fontWeight: FontWeight.w700)),
                    const SizedBox(height: 4),
                    SelectableText(item.url, style: theme.textTheme.bodySmall),
                    const SizedBox(height: 10),
                    Wrap(
                      spacing: 8,
                      children: [
                        OutlinedButton.icon(
                          onPressed: () =>
                              Clipboard.setData(ClipboardData(text: item.url)),
                          icon: const Icon(Icons.copy, size: 15),
                          label: const Text('Copy URL'),
                        ),
                        if (showSaveButton)
                          OutlinedButton.icon(
                            onPressed: () => onSaveLink(item),
                            icon: const Icon(Icons.folder_open, size: 15),
                            label: Text(
                              item.encrypted
                                  ? 'Save encrypted file'
                                  : 'Save to folder',
                            ),
                          ),
                      ],
                    ),
                  ],
                ),
              ),
            ],
          ),
        );
      },
    );
  }
}

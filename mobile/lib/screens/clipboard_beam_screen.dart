import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../models/transfer_models.dart';

class ClipboardBeamScreen extends StatefulWidget {
  const ClipboardBeamScreen({
    super.key,
    required this.snippets,
    required this.onSendSnippet,
  });

  final List<ClipboardSnippet> snippets;
  final void Function(String text) onSendSnippet;

  @override
  State<ClipboardBeamScreen> createState() => _ClipboardBeamScreenState();
}

class _ClipboardBeamScreenState extends State<ClipboardBeamScreen> {
  final _controller = TextEditingController();

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);

    return Padding(
      padding: const EdgeInsets.all(24),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text('Instant Clipboard Beam', style: theme.textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w700)),
          const SizedBox(height: 12),
          TextField(
            controller: _controller,
            maxLines: 3,
            decoration: InputDecoration(
              hintText: 'Paste text, links, or commands to beam across paired devices...',
              border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
            ),
          ),
          const SizedBox(height: 12),
          FilledButton.icon(
            onPressed: () {
              final text = _controller.text.trim();
              if (text.isEmpty) return;
              widget.onSendSnippet(text);
              _controller.clear();
            },
            icon: const Icon(Icons.send, size: 16),
            label: const Text('Beam to Device'),
          ),
          const SizedBox(height: 20),
          Expanded(
            child: ListView.separated(
              itemCount: widget.snippets.length,
              separatorBuilder: (_, __) => const SizedBox(height: 10),
              itemBuilder: (context, index) {
                final item = widget.snippets[index];
                return ListTile(
                  tileColor: theme.colorScheme.surface,
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(12),
                    side: BorderSide(color: theme.dividerColor),
                  ),
                  title: Text(item.text, maxLines: 2, overflow: TextOverflow.ellipsis),
                  subtitle: Text(item.peerName),
                  trailing: IconButton(
                    icon: const Icon(Icons.copy, size: 18),
                    onPressed: () => Clipboard.setData(ClipboardData(text: item.text)),
                  ),
                );
              },
            ),
          ),
        ],
      ),
    );
  }
}

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../models/transfer_models.dart';

class HistoryScreen extends StatefulWidget {
  const HistoryScreen({
    super.key,
    required this.entries,
    required this.onClearHistory,
  });

  final List<TransferHistoryEntry> entries;
  final VoidCallback onClearHistory;

  @override
  State<HistoryScreen> createState() => _HistoryScreenState();
}

class _HistoryScreenState extends State<HistoryScreen> {
  String _query = '';
  String _filter = 'all';

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final filtered = widget.entries.where((e) {
      if (_filter != 'all' && e.direction != _filter) return false;
      if (_query.trim().isEmpty) return true;
      final q = _query.toLowerCase();
      return e.fileName.toLowerCase().contains(q) ||
          e.peerName.toLowerCase().contains(q) ||
          (e.sha256 ?? '').toLowerCase().contains(q);
    }).toList();

    return SingleChildScrollView(
      padding: const EdgeInsets.all(24),
      child: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 1120),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          'Verified Transfer Log',
                          style: theme.textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w700),
                        ),
                        const SizedBox(height: 4),
                        Text(
                          'Sent & received files with SHA-256 verification receipts.',
                          style: theme.textTheme.bodySmall?.copyWith(
                            color: theme.colorScheme.onSurface.withAlpha(166),
                          ),
                        ),
                      ],
                    ),
                  ),
                  if (widget.entries.isNotEmpty) ...[
                    const SizedBox(width: 12),
                    OutlinedButton.icon(
                      onPressed: widget.onClearHistory,
                      icon: const Icon(Icons.delete_outline, size: 16),
                      label: const Text('Clear'),
                    ),
                  ],
                ],
              ),
              const SizedBox(height: 16),
              Wrap(
                spacing: 12,
                runSpacing: 12,
                alignment: WrapAlignment.spaceBetween,
                children: [
                  SegmentedButton<String>(
                    segments: const [
                      ButtonSegment(value: 'all', label: Text('All')),
                      ButtonSegment(value: 'send', label: Text('Sent')),
                      ButtonSegment(value: 'receive', label: Text('Received')),
                    ],
                    selected: {_filter},
                    onSelectionChanged: (s) => setState(() => _filter = s.first),
                  ),
                  SizedBox(
                    width: 280,
                    child: TextField(
                      onChanged: (v) => setState(() => _query = v),
                      decoration: InputDecoration(
                        isDense: true,
                        prefixIcon: const Icon(Icons.search, size: 18),
                        hintText: 'Filter by file, peer, SHA-256',
                        border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
                      ),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 20),
              if (filtered.isEmpty)
                Container(
                  width: double.infinity,
                  padding: const EdgeInsets.all(28),
                  decoration: BoxDecoration(
                    color: theme.colorScheme.surface,
                    borderRadius: BorderRadius.circular(14),
                    border: Border.all(color: theme.dividerColor),
                  ),
                  child: Text(
                    widget.entries.isEmpty
                        ? 'No verified transfers logged yet.'
                        : 'No transfers match your current search.',
                    textAlign: TextAlign.center,
                    style: theme.textTheme.bodyMedium,
                  ),
                )
              else
                for (final entry in filtered)
                  Container(
                    margin: const EdgeInsets.only(bottom: 10),
                    padding: const EdgeInsets.all(16),
                    decoration: BoxDecoration(
                      color: theme.colorScheme.surface,
                      borderRadius: BorderRadius.circular(14),
                      border: Border.all(color: theme.dividerColor),
                    ),
                    child: Row(
                      children: [
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                '${entry.fileName}${entry.encrypted ? ' · E2EE' : ''}${entry.isBundle ? ' · ZIP Bundle' : ''}',
                                style: theme.textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w700),
                              ),
                              const SizedBox(height: 4),
                              Text(
                                '${entry.direction == 'send' ? 'To' : 'From'} ${entry.peerName} · ${entry.mode.label}',
                                style: theme.textTheme.bodySmall,
                              ),
                              if (entry.sha256 != null) ...[
                                const SizedBox(height: 2),
                                Text(
                                  'SHA-256: ${entry.sha256}',
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: theme.textTheme.bodySmall?.copyWith(
                                    color: theme.colorScheme.onSurface.withAlpha(166),
                                  ),
                                ),
                              ],
                            ],
                          ),
                        ),
                        OutlinedButton.icon(
                          onPressed: () {
                            final receipt =
                                'SageSend Verified Receipt\nFile: ${entry.fileName}\nPeer: ${entry.peerName}\nSHA-256: ${entry.sha256 ?? "N/A"}';
                            Clipboard.setData(ClipboardData(text: receipt));
                          },
                          icon: const Icon(Icons.copy, size: 15),
                          label: const Text('Copy Receipt'),
                        ),
                      ],
                    ),
                  ),
            ],
          ),
        ),
      ),
    );
  }
}

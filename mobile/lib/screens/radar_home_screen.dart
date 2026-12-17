import 'dart:async';
import 'dart:io';
import 'package:desktop_drop/desktop_drop.dart';
import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:qr_flutter/qr_flutter.dart';
import '../models/transfer_models.dart';
import '../services/transfer_engine_client.dart';
import '../widgets/nearby_radar.dart';

class HotspotSendCommand {
  const HotspotSendCommand({
    required this.profile,
    this.encrypt = false,
    this.bundleAsZip = false,
    this.targetPeerId,
    this.targetPeerName,
  });

  final TransportMode profile;
  final bool encrypt;
  final bool bundleAsZip;
  final String? targetPeerId;
  final String? targetPeerName;
}

class RadarHomeScreen extends StatefulWidget {
  const RadarHomeScreen({
    super.key,
    required this.client,
    required this.localDeviceId,
    required this.localDeviceName,
    required this.localPairCode,
    required this.peers,
    required this.selectedTargetIds,
    required this.visibility,
    required this.transport,
    required this.tasks,
    required this.chimeEnabled,
    required this.onToggleTarget,
    required this.onRadarPeerTap,
    required this.onVisibilityChanged,
    required this.onTransportChanged,
    required this.onToggleChime,
    required this.onOpenPairSheet,
    required this.onOpenHotspotSheet,
    this.sharedHotspotsCount = 0,
    this.isSharingHotspot = false,
    this.hotspotSendStream,
    required this.onTaskUpdated,
    required this.onBundleLinkCreated,
  });

  final TransferEngineClient client;
  final String localDeviceId;
  final String localDeviceName;
  final String localPairCode;
  final List<PeerDevice> peers;
  final List<String> selectedTargetIds;
  final VisibilityMode visibility;
  final TransportMode transport;
  final List<TransferTask> tasks;
  final bool chimeEnabled;
  final void Function(String targetId) onToggleTarget;
  final void Function(PeerDevice peer) onRadarPeerTap;
  final void Function(VisibilityMode visibility) onVisibilityChanged;
  final void Function(TransportMode mode) onTransportChanged;
  final VoidCallback onToggleChime;
  final VoidCallback onOpenPairSheet;
  final VoidCallback onOpenHotspotSheet;
  final int sharedHotspotsCount;
  final bool isSharingHotspot;
  final Stream<HotspotSendCommand>? hotspotSendStream;
  final void Function(TransferTask task) onTaskUpdated;
  final void Function(ShareLinkItem link) onBundleLinkCreated;

  @override
  State<RadarHomeScreen> createState() => _RadarHomeScreenState();
}

class _RadarHomeScreenState extends State<RadarHomeScreen> {
  final List<File> _queued = [];
  bool _dragging = false;
  bool _encryptE2EE = false;
  bool _bundleAsZip = false;
  String? _watchFolderPath;
  StreamSubscription<FileSystemEvent>? _watchSub;
  StreamSubscription<HotspotSendCommand>? _hotspotSendSub;

  @override
  void initState() {
    super.initState();
    _hotspotSendSub = widget.hotspotSendStream?.listen((cmd) async {
      if (!mounted) return;
      setState(() {
        _encryptE2EE = cmd.encrypt;
        _bundleAsZip = cmd.encrypt ? false : cmd.bundleAsZip;
      });
      try {
        if (_queued.isEmpty) {
          await _pickFiles();
        }
        if (mounted && _queued.isNotEmpty) {
          await _startTransfers(
            targetPeerId: cmd.targetPeerId,
            targetPeerName: cmd.targetPeerName,
            mode: cmd.profile,
          );
        }
      } catch (error) {
        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(content: Text('Could not start transfer: $error')),
          );
        }
      }
    });
  }

  @override
  void dispose() {
    _hotspotSendSub?.cancel();
    _watchSub?.cancel();
    super.dispose();
  }

  Future<void> _pickFiles() async {
    final result = await FilePicker.platform.pickFiles(allowMultiple: true);
    if (result == null) return;
    setState(() {
      for (final p in result.paths.whereType<String>()) {
        _queued.add(File(p));
      }
    });
  }

  Future<void> _toggleWatchFolder() async {
    if (_watchFolderPath != null) {
      await _watchSub?.cancel();
      _watchSub = null;
      setState(() => _watchFolderPath = null);
      return;
    }

    final dirPath = await FilePicker.platform.getDirectoryPath();
    if (dirPath == null) return;

    final dir = Directory(dirPath);
    if (!await dir.exists()) return;

    await _watchSub?.cancel();
    _watchSub = dir.watch(events: FileSystemEvent.create).listen((event) {
      if (!event.isDirectory) {
        _streamSingleFiles([File(event.path)]);
      }
    });
    setState(() => _watchFolderPath = dirPath);
  }

  Future<void> _streamSingleFiles(
    List<File> files, {
    String? targetPeerId,
    String? targetPeerName,
    TransportMode? mode,
  }) async {
    final remotePeers = widget.peers
        .where((p) =>
            p.id != widget.localDeviceId &&
            widget.selectedTargetIds.contains(p.id))
        .toList();

    final targets = targetPeerId != null
        ? [(id: targetPeerId, name: targetPeerName ?? 'Nearby device')]
        : remotePeers.isEmpty
            ? [(id: null, name: 'Local HTTP Vault')]
            : remotePeers
                .map((peer) => (id: peer.id, name: peer.name))
                .toList();
    final transferMode = mode ?? widget.transport;
    final completedIds = <String>[];

    for (final target in targets) {
      for (final file in files) {
        String? lastId;
        await for (final task in widget.client.streamLargeFile(
          file: file,
          mode: transferMode,
          senderPeerId: widget.localDeviceId,
          senderName: widget.localDeviceName,
          targetPeerId: target.id,
          targetPeerName: target.name,
          encrypted: _encryptE2EE,
        )) {
          lastId = task.id;
          widget.onTaskUpdated(task);
        }
        if (lastId != null && target.id == null) {
          completedIds.add(lastId);
        }
      }
    }

    if (_bundleAsZip && !_encryptE2EE && completedIds.length > 1) {
      final bundle = await widget.client.createZipBundle(
        fileIds: completedIds,
        bundleName: 'SageSend-${completedIds.length}files.zip',
      );
      if (bundle != null) {
        widget.onBundleLinkCreated(bundle);
      }
    }

    if (widget.chimeEnabled) {
      HapticFeedback.lightImpact();
    }
  }

  Future<void> _startTransfers({
    String? targetPeerId,
    String? targetPeerName,
    TransportMode? mode,
  }) async {
    final files = List<File>.from(_queued);
    setState(() => _queued.clear());
    await _streamSingleFiles(
      files,
      targetPeerId: targetPeerId,
      targetPeerName: targetPeerName,
      mode: mode,
    );
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final remotePeers =
        widget.peers.where((p) => p.id != widget.localDeviceId).toList();
    final formattedPair =
        '${widget.localPairCode.substring(0, 3)} ${widget.localPairCode.substring(3)}';

    final progressByPeer = <String, double>{};
    for (final task in widget.tasks) {
      if (task.peerId != null && task.status == 'uploading') {
        progressByPeer[task.peerId!] = task.progress;
      }
    }

    return SingleChildScrollView(
      padding: const EdgeInsets.all(24),
      child: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 1120),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Wrap(
                spacing: 12,
                runSpacing: 12,
                alignment: WrapAlignment.spaceBetween,
                crossAxisAlignment: WrapCrossAlignment.center,
                children: [
                  Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        'Unified local & proximity file transfer',
                        style: theme.textTheme.headlineMedium
                            ?.copyWith(fontWeight: FontWeight.w700),
                      ),
                      const SizedBox(height: 4),
                      Text(
                        'Private LAN streaming, Wi-Fi HTTP URLs, Bluetooth handoff, and client-side E2EE.',
                        style: theme.textTheme.bodyMedium?.copyWith(
                          color: theme.colorScheme.onSurface.withAlpha(166),
                        ),
                      ),
                    ],
                  ),
                  Wrap(
                    spacing: 10,
                    runSpacing: 10,
                    crossAxisAlignment: WrapCrossAlignment.center,
                    children: [
                      OutlinedButton.icon(
                        onPressed: widget.onToggleChime,
                        icon: Icon(
                          widget.chimeEnabled
                              ? Icons.volume_up
                              : Icons.volume_off,
                          size: 16,
                        ),
                        label: Text(widget.chimeEnabled ? 'Chime On' : 'Muted'),
                      ),
                      SegmentedButton<VisibilityMode>(
                        segments: const [
                          ButtonSegment(
                              value: VisibilityMode.everyone,
                              label: Text('Everyone')),
                          ButtonSegment(
                              value: VisibilityMode.contacts,
                              label: Text('Contacts')),
                          ButtonSegment(
                              value: VisibilityMode.hidden,
                              label: Text('Hidden')),
                        ],
                        selected: {widget.visibility},
                        onSelectionChanged: (set) =>
                            widget.onVisibilityChanged(set.first),
                      ),
                      OutlinedButton.icon(
                        onPressed: widget.onOpenHotspotSheet,
                        icon: const Icon(Icons.wifi_tethering, size: 16),
                        label: Text(
                          widget.sharedHotspotsCount > 0
                              ? 'Hotspot · ${widget.sharedHotspotsCount} Ready'
                              : widget.isSharingHotspot
                                  ? 'Hotspot · Live'
                                  : 'Custom Hotspot',
                        ),
                      ),
                      FilledButton.icon(
                        onPressed: widget.onOpenPairSheet,
                        icon: const Icon(Icons.qr_code_2, size: 18),
                        label: Text('Pair Device · $formattedPair'),
                      ),
                    ],
                  ),
                ],
              ),
              const SizedBox(height: 24),

              // Transport Mode Selector
              Wrap(
                spacing: 12,
                runSpacing: 12,
                children: TransportMode.values.map((m) {
                  final active = widget.transport == m;
                  return InkWell(
                    borderRadius: BorderRadius.circular(14),
                    onTap: () => widget.onTransportChanged(m),
                    child: AnimatedContainer(
                      duration: const Duration(milliseconds: 160),
                      width: 260,
                      padding: const EdgeInsets.all(16),
                      decoration: BoxDecoration(
                        color: active
                            ? theme.colorScheme.primary
                            : theme.colorScheme.surface,
                        borderRadius: BorderRadius.circular(14),
                        border: Border.all(
                          color: active
                              ? theme.colorScheme.primary
                              : theme.dividerColor,
                        ),
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            m.label,
                            style: theme.textTheme.titleSmall?.copyWith(
                              fontWeight: FontWeight.w700,
                              color: active
                                  ? theme.colorScheme.onPrimary
                                  : theme.colorScheme.onSurface,
                            ),
                          ),
                          const SizedBox(height: 4),
                          Text(
                            m.protocol,
                            style: theme.textTheme.bodySmall?.copyWith(
                              color: (active
                                      ? theme.colorScheme.onPrimary
                                      : theme.colorScheme.onSurface)
                                  .withAlpha(184),
                            ),
                          ),
                        ],
                      ),
                    ),
                  );
                }).toList(),
              ),
              const SizedBox(height: 24),

              // Multi-Target Destination Selector
              Text(
                'Destination Targets (tap multiple peers to broadcast)',
                style: theme.textTheme.titleSmall
                    ?.copyWith(fontWeight: FontWeight.w700),
              ),
              const SizedBox(height: 10),
              Wrap(
                spacing: 10,
                runSpacing: 10,
                children: [
                  ChoiceChip(
                    label: const Text('Local HTTP URL & QR'),
                    selected: widget.selectedTargetIds.contains('http-vault'),
                    onSelected: (_) => widget.onToggleTarget('http-vault'),
                  ),
                  for (final peer in remotePeers)
                    ChoiceChip(
                      label: Text(
                          '${peer.name} (${peer.isPaired ? "Paired · " : ""}${peer.platform})'),
                      selected: widget.selectedTargetIds.contains(peer.id),
                      onSelected: (_) => widget.onToggleTarget(peer.id),
                    ),
                ],
              ),
              const SizedBox(height: 20),

              // Pulsating & Flowing Multi-Peer Nearby Radar
              NearbyRadar(
                peers: remotePeers,
                selectedTargetIds: widget.selectedTargetIds,
                progressByPeer: progressByPeer,
                visibility: widget.visibility,
                transport: widget.transport,
                onPeerTap: widget.onRadarPeerTap,
              ),
              const SizedBox(height: 20),

              // Drop Zone Card + Watch Folder + E2EE + ZIP Bundle
              DropTarget(
                onDragEntered: (_) => setState(() => _dragging = true),
                onDragExited: (_) => setState(() => _dragging = false),
                onDragDone: (details) {
                  setState(() {
                    _dragging = false;
                    for (final item in details.files) {
                      _queued.add(File(item.path));
                    }
                  });
                },
                child: Container(
                  width: double.infinity,
                  padding: const EdgeInsets.all(24),
                  decoration: BoxDecoration(
                    color: _dragging
                        ? theme.colorScheme.secondary
                        : theme.colorScheme.surface,
                    borderRadius: BorderRadius.circular(16),
                    border: Border.all(color: theme.dividerColor),
                  ),
                  child: Column(
                    children: [
                      Container(
                        width: 48,
                        height: 48,
                        decoration: BoxDecoration(
                          color: theme.colorScheme.primary,
                          borderRadius: BorderRadius.circular(14),
                        ),
                        child: Icon(Icons.upload_rounded,
                            color: theme.colorScheme.onPrimary),
                      ),
                      const SizedBox(height: 12),
                      Text(
                        _queued.isEmpty
                            ? 'Drop files here, watch a folder, or browse to stream'
                            : '${_queued.length} files ready to stream',
                        style: theme.textTheme.titleMedium
                            ?.copyWith(fontWeight: FontWeight.w600),
                      ),
                      const SizedBox(height: 14),
                      Wrap(
                        spacing: 10,
                        runSpacing: 10,
                        alignment: WrapAlignment.center,
                        children: [
                          FilterChip(
                            avatar: const Icon(Icons.shield_outlined, size: 16),
                            label: const Text('AES-256-GCM E2EE'),
                            selected: _encryptE2EE,
                            onSelected: (v) => setState(() {
                              _encryptE2EE = v;
                              if (v) _bundleAsZip = false;
                            }),
                          ),
                          if (_queued.length > 1)
                            FilterChip(
                              avatar:
                                  const Icon(Icons.archive_outlined, size: 16),
                              label: const Text('Streaming .zip Bundle'),
                              selected: _bundleAsZip,
                              onSelected: _encryptE2EE
                                  ? null
                                  : (v) => setState(() => _bundleAsZip = v),
                            ),
                          OutlinedButton.icon(
                            onPressed: _toggleWatchFolder,
                            icon: const Icon(Icons.folder_copy_outlined,
                                size: 16),
                            label: Text(_watchFolderPath == null
                                ? 'Watch Folder'
                                : 'Stop Watching'),
                          ),
                        ],
                      ),
                      if (_watchFolderPath != null) ...[
                        const SizedBox(height: 8),
                        Text(
                          'Auto-beaming new files in $_watchFolderPath',
                          style: theme.textTheme.bodySmall,
                        ),
                      ],
                      const SizedBox(height: 16),
                      Wrap(
                        spacing: 12,
                        runSpacing: 12,
                        children: [
                          OutlinedButton.icon(
                            onPressed: _pickFiles,
                            icon: const Icon(Icons.upload_file, size: 18),
                            label: const Text('Select Files'),
                          ),
                          FilledButton.icon(
                            onPressed: _queued.isEmpty ? null : _startTransfers,
                            icon: const Icon(Icons.send, size: 18),
                            label: Text(_queued.isEmpty
                                ? 'Queue Empty'
                                : 'Start Transfer'),
                          ),
                        ],
                      ),
                    ],
                  ),
                ),
              ),
              const SizedBox(height: 24),

              // Active & Completed Transfers
              for (final task in widget.tasks) ...[
                Container(
                  margin: const EdgeInsets.only(bottom: 12),
                  padding: const EdgeInsets.all(16),
                  decoration: BoxDecoration(
                    color: theme.colorScheme.surface,
                    borderRadius: BorderRadius.circular(14),
                    border: Border.all(color: theme.dividerColor),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Expanded(
                            child: Text(
                              '${task.fileName}${task.encrypted ? ' · E2EE' : ''}',
                              overflow: TextOverflow.ellipsis,
                              style: theme.textTheme.titleSmall
                                  ?.copyWith(fontWeight: FontWeight.w600),
                            ),
                          ),
                          Text(
                            '${task.speedMbps.toStringAsFixed(1)} MB/s · ${task.status}',
                            style: theme.textTheme.bodySmall,
                          ),
                        ],
                      ),
                      const SizedBox(height: 10),
                      LinearProgressIndicator(
                          value: task.progress, minHeight: 5),
                      if (task.httpUrl != null) ...[
                        const SizedBox(height: 12),
                        Row(
                          children: [
                            QrImageView(
                              data: task.httpUrl!,
                              size: 84,
                              eyeStyle: QrEyeStyle(
                                eyeShape: QrEyeShape.square,
                                color: theme.colorScheme.onSurface,
                              ),
                              dataModuleStyle: QrDataModuleStyle(
                                dataModuleShape: QrDataModuleShape.square,
                                color: theme.colorScheme.onSurface,
                              ),
                            ),
                            const SizedBox(width: 14),
                            Expanded(
                              child: SelectableText(
                                task.httpUrl!,
                                style: theme.textTheme.bodySmall,
                              ),
                            ),
                          ],
                        ),
                      ],
                    ],
                  ),
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

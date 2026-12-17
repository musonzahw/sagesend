import 'dart:math' as math;
import 'package:flutter/material.dart';
import '../models/transfer_models.dart';

class NearbyRadar extends StatefulWidget {
  const NearbyRadar({
    super.key,
    required this.peers,
    required this.selectedTargetIds,
    required this.progressByPeer,
    required this.visibility,
    required this.transport,
    required this.onPeerTap,
  });

  final List<PeerDevice> peers;
  final List<String> selectedTargetIds;
  final Map<String, double> progressByPeer;
  final VisibilityMode visibility;
  final TransportMode transport;
  final void Function(PeerDevice peer) onPeerTap;

  @override
  State<NearbyRadar> createState() => _NearbyRadarState();
}

class _NearbyRadarState extends State<NearbyRadar>
    with SingleTickerProviderStateMixin {
  late final AnimationController _controller;

  @override
  void initState() {
    super.initState();
    _controller = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 4800),
    )..repeat();
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  IconData _platformIcon(String platform) {
    switch (platform) {
      case 'iOS':
      case 'Android':
        return Icons.smartphone;
      default:
        return Icons.laptop;
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final isVisible = widget.visibility != VisibilityMode.hidden;
    final disableAnimations =
        MediaQuery.maybeOf(context)?.disableAnimations ?? false;

    const double canvasSize = 316;
    const double peerRadius = 110;

    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(20),
      decoration: BoxDecoration(
        color: theme.colorScheme.surface,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: theme.dividerColor),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    'Nearby Radar',
                    style: theme.textTheme.titleMedium
                        ?.copyWith(fontWeight: FontWeight.w700),
                  ),
                  const SizedBox(height: 2),
                  Text(
                    '${widget.peers.length} ${widget.peers.length == 1 ? 'peer' : 'peers'} nearby · ${widget.transport.label}',
                    style: theme.textTheme.bodySmall?.copyWith(
                      color: theme.colorScheme.onSurface.withAlpha(166),
                    ),
                  ),
                ],
              ),
              Text(
                isVisible ? 'Scanning' : 'Hidden',
                style: theme.textTheme.labelMedium?.copyWith(
                  color: theme.colorScheme.onSurface.withAlpha(184),
                  fontWeight: FontWeight.w600,
                ),
              ),
            ],
          ),
          const SizedBox(height: 16),
          Center(
            child: Container(
              width: canvasSize,
              height: canvasSize,
              decoration: BoxDecoration(
                color: theme.scaffoldBackgroundColor,
                borderRadius: BorderRadius.circular(20),
                border: Border.all(color: theme.dividerColor),
              ),
              child: ClipRRect(
                borderRadius: BorderRadius.circular(20),
                child: AnimatedBuilder(
                  animation: _controller,
                  builder: (context, _) {
                    final t = disableAnimations ? 0.25 : _controller.value;
                    final selectedOffsets = <Offset>[];
                    for (int i = 0; i < widget.peers.length; i++) {
                      if (widget.selectedTargetIds
                          .contains(widget.peers[i].id)) {
                        final angle = (i / widget.peers.length) * 2 * math.pi -
                            math.pi / 2;
                        selectedOffsets.add(Offset(
                          math.cos(angle) * peerRadius,
                          math.sin(angle) * peerRadius,
                        ));
                      }
                    }

                    final coreScale = isVisible && !disableAnimations
                        ? 1.0 + 0.055 * math.sin(t * 2 * math.pi * 2)
                        : 1.0;

                    return Stack(
                      alignment: Alignment.center,
                      children: [
                        CustomPaint(
                          size: const Size(canvasSize, canvasSize),
                          painter: _NearbyRadarPainter(
                            progress: t,
                            isVisible: isVisible,
                            animate: !disableAnimations,
                            primaryColor: theme.colorScheme.primary,
                            ringBorderColor: theme.dividerColor,
                            selectedPeerOffsets: selectedOffsets,
                          ),
                        ),
                        // Center Emitter Node
                        Column(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Transform.scale(
                              scale: coreScale,
                              child: Container(
                                width: 54,
                                height: 54,
                                decoration: BoxDecoration(
                                  color: theme.colorScheme.primary
                                      .withAlpha(isVisible ? 255 : 166),
                                  borderRadius: BorderRadius.circular(15),
                                  boxShadow: isVisible
                                      ? [
                                          BoxShadow(
                                            color: theme.colorScheme.primary
                                                .withAlpha(41),
                                            blurRadius: 16,
                                            spreadRadius: 2,
                                          ),
                                        ]
                                      : null,
                                ),
                                child: Icon(
                                  Icons.sensors,
                                  color: theme.colorScheme.onPrimary,
                                  size: 26,
                                ),
                              ),
                            ),
                            const SizedBox(height: 6),
                            Text(
                              'This Device',
                              style: theme.textTheme.labelSmall
                                  ?.copyWith(fontWeight: FontWeight.w700),
                            ),
                          ],
                        ),
                        // Discovered Peers on Orbital Ring with per-peer progress ring
                        for (int i = 0; i < widget.peers.length; i++)
                          Builder(
                            builder: (context) {
                              final peer = widget.peers[i];
                              final angle =
                                  (i / math.max(widget.peers.length, 1)) *
                                          2 *
                                          math.pi -
                                      math.pi / 2;
                              final floatY = disableAnimations
                                  ? 0.0
                                  : math.sin(t * 2 * math.pi + i * 1.3) * 2.5;
                              final dx = math.cos(angle) * peerRadius;
                              final dy = math.sin(angle) * peerRadius + floatY;
                              final selected =
                                  widget.selectedTargetIds.contains(peer.id);
                              final peerProg = widget.progressByPeer[peer.id];

                              return Transform.translate(
                                offset: Offset(dx, dy),
                                child: Stack(
                                  alignment: Alignment.center,
                                  children: [
                                    if (peerProg != null)
                                      SizedBox(
                                        width: 68,
                                        height: 68,
                                        child: CircularProgressIndicator(
                                          value: peerProg.clamp(0.0, 1.0),
                                          strokeWidth: 2.5,
                                          color: Colors.green,
                                          backgroundColor: theme.dividerColor,
                                        ),
                                      ),
                                    Material(
                                      color: Colors.transparent,
                                      child: InkWell(
                                        borderRadius: BorderRadius.circular(12),
                                        onTap: () => widget.onPeerTap(peer),
                                        child: AnimatedContainer(
                                          duration:
                                              const Duration(milliseconds: 160),
                                          padding: const EdgeInsets.symmetric(
                                              horizontal: 10, vertical: 7),
                                          decoration: BoxDecoration(
                                            color: selected
                                                ? theme.colorScheme.primary
                                                : theme.colorScheme.surface,
                                            borderRadius:
                                                BorderRadius.circular(12),
                                            border: Border.all(
                                              color: selected
                                                  ? theme.colorScheme.primary
                                                  : theme.dividerColor,
                                            ),
                                          ),
                                          child: Column(
                                            mainAxisSize: MainAxisSize.min,
                                            children: [
                                              Icon(
                                                _platformIcon(peer.platform),
                                                size: 16,
                                                color: selected
                                                    ? theme
                                                        .colorScheme.onPrimary
                                                    : theme
                                                        .colorScheme.onSurface,
                                              ),
                                              const SizedBox(height: 2),
                                              ConstrainedBox(
                                                constraints:
                                                    const BoxConstraints(
                                                        maxWidth: 74),
                                                child: Text(
                                                  peer.name,
                                                  maxLines: 1,
                                                  overflow:
                                                      TextOverflow.ellipsis,
                                                  style: theme
                                                      .textTheme.labelSmall
                                                      ?.copyWith(
                                                    fontSize: 10,
                                                    fontWeight: FontWeight.w600,
                                                    color: selected
                                                        ? theme.colorScheme
                                                            .onPrimary
                                                        : theme.colorScheme
                                                            .onSurface,
                                                  ),
                                                ),
                                              ),
                                            ],
                                          ),
                                        ),
                                      ),
                                    ),
                                  ],
                                ),
                              );
                            },
                          ),
                      ],
                    );
                  },
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _NearbyRadarPainter extends CustomPainter {
  _NearbyRadarPainter({
    required this.progress,
    required this.isVisible,
    required this.animate,
    required this.primaryColor,
    required this.ringBorderColor,
    required this.selectedPeerOffsets,
  });

  final double progress;
  final bool isVisible;
  final bool animate;
  final Color primaryColor;
  final Color ringBorderColor;
  final List<Offset> selectedPeerOffsets;

  @override
  void paint(Canvas canvas, Size size) {
    final center = Offset(size.width / 2, size.height / 2);
    final maxRadius = size.width * 0.46;

    // Concentric calibration rings
    final ringPaint = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = 1.0
      ..color = ringBorderColor;

    for (final factor in [0.38, 0.70, 1.0]) {
      canvas.drawCircle(center, maxRadius * factor, ringPaint);
    }

    // Crosshair axes
    final axisPaint = Paint()
      ..strokeWidth = 1.0
      ..color = ringBorderColor.withAlpha(166);
    canvas.drawLine(
      Offset(center.dx - maxRadius, center.dy),
      Offset(center.dx + maxRadius, center.dy),
      axisPaint,
    );
    canvas.drawLine(
      Offset(center.dx, center.dy - maxRadius),
      Offset(center.dx, center.dy + maxRadius),
      axisPaint,
    );

    if (!isVisible) return;

    // 1. Counter-rotating dashed orbital ring
    final orbitRadius = maxRadius * 0.87;
    final orbitAngleOffset = -progress * 2 * math.pi;
    final orbitPaint = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = 1.1
      ..color = primaryColor.withAlpha(56);
    const dashCount = 36;
    const step = (2 * math.pi) / dashCount;
    for (int i = 0; i < dashCount; i++) {
      final start = orbitAngleOffset + i * step;
      canvas.drawArc(
        Rect.fromCircle(center: center, radius: orbitRadius),
        start,
        step * 0.45,
        false,
        orbitPaint,
      );
    }

    // 2. Flowing conic radar sweep
    if (animate) {
      final sweepAngle = progress * 2 * math.pi;
      final sweepRect = Rect.fromCircle(center: center, radius: maxRadius);
      final sweepPaint = Paint()
        ..shader = SweepGradient(
          center: Alignment.center,
          startAngle: 0.0,
          endAngle: math.pi * 0.55,
          colors: [
            Colors.transparent,
            primaryColor.withAlpha(10),
            primaryColor.withAlpha(41),
          ],
          stops: const [0.0, 0.55, 1.0],
          transform: GradientRotation(sweepAngle),
        ).createShader(sweepRect);

      canvas.drawCircle(center, maxRadius, sweepPaint);

      final rayAngle = sweepAngle + math.pi * 0.55;
      final rayEnd = Offset(
        center.dx + math.cos(rayAngle) * maxRadius,
        center.dy + math.sin(rayAngle) * maxRadius,
      );
      final rayPaint = Paint()
        ..strokeWidth = 1.5
        ..shader = LinearGradient(
          colors: [
            primaryColor.withAlpha(115),
            primaryColor.withAlpha(5),
          ],
        ).createShader(Rect.fromPoints(center, rayEnd));
      canvas.drawLine(center, rayEnd, rayPaint);
    }

    // 3. Three staggered outward-pulsating ripple waves
    for (int i = 0; i < 3; i++) {
      final rawPhase = (progress + i / 3.0) % 1.0;
      final eased = Curves.easeOutCubic.transform(rawPhase);
      final radius = maxRadius * (0.24 + eased * 0.82);
      final fade = rawPhase < 0.18
          ? (rawPhase / 0.18)
          : (1.0 - (rawPhase - 0.18) / 0.82);
      final alpha = (fade.clamp(0.0, 1.0)) * 0.34;

      final fillPaint = Paint()
        ..style = PaintingStyle.fill
        ..color = primaryColor.withAlpha((alpha * 0.14 * 255).round());
      canvas.drawCircle(center, radius, fillPaint);

      final waveStroke = Paint()
        ..style = PaintingStyle.stroke
        ..strokeWidth = 1.4
        ..color = primaryColor.withAlpha((alpha * 255).round());
      canvas.drawCircle(center, radius, waveStroke);
    }

    // 4. Flowing dashed beams to all selected broadcast peers
    for (final offset in selectedPeerOffsets) {
      final target = center + offset;
      final delta = target - center;
      final dist = delta.distance;
      if (dist > 1) {
        final dir = delta / dist;
        final beamPaint = Paint()
          ..strokeWidth = 1.8
          ..strokeCap = StrokeCap.round
          ..color = primaryColor.withAlpha(122);

        const segLen = 6.0;
        const gapLen = 6.0;
        const cycle = segLen + gapLen;
        double d = (progress * 72.0) % cycle - cycle;
        while (d < dist) {
          final startDist = math.max(0.0, d);
          final endDist = math.min(dist, d + segLen);
          if (endDist > startDist) {
            canvas.drawLine(
                center + dir * startDist, center + dir * endDist, beamPaint);
          }
          d += cycle;
        }
      }
    }
  }

  @override
  bool shouldRepaint(covariant _NearbyRadarPainter oldDelegate) {
    return oldDelegate.progress != progress ||
        oldDelegate.isVisible != isVisible ||
        oldDelegate.primaryColor != primaryColor ||
        oldDelegate.selectedPeerOffsets.length != selectedPeerOffsets.length;
  }
}

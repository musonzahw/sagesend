import { useState } from 'react';
import { Check, Copy, ExternalLink, FolderTree, Layers, Server, Smartphone } from 'lucide-react';

type StackTab = 'flutter' | 'rust' | 'laravel';

const FLUTTER_CODE = `// mobile/lib/theme/sagesend_theme.dart
import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';

class SageSendTheme {
  static const warmIvory = Color(0xFFF7F4ED);
  static const warmCard = Color(0xFFFAF8F3);
  static const warmBorder = Color(0xFFE2DDD2);
  static const pureBlack = Color(0xFF000000);
  static const darkCard = Color(0xFF0A0A0A);
  static const darkBorder = Color(0xFF1F1F1E);
  static const pitchBlack = Color(0xFF0B0B0A);
  static const ivoryButton = Color(0xFFF5F1E8);

  static ThemeData light() {
    final base = ThemeData.light(useMaterial3: true);
    return base.copyWith(
      scaffoldBackgroundColor: warmIvory,
      textTheme: GoogleFonts.manropeTextTheme(base.textTheme).apply(
        bodyColor: const Color(0xFF111110),
        displayColor: const Color(0xFF111110),
      ),
      colorScheme: const ColorScheme.light(
        surface: warmCard,
        primary: pitchBlack,
        onPrimary: warmIvory,
        onSurface: Color(0xFF111110),
      ),
      filledButtonTheme: FilledButtonThemeData(
        style: FilledButton.styleFrom(
          backgroundColor: pitchBlack,
          foregroundColor: warmIvory,
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
        ),
      ),
    );
  }

  static ThemeData dark() {
    final base = ThemeData.dark(useMaterial3: true);
    return base.copyWith(
      scaffoldBackgroundColor: pureBlack,
      textTheme: GoogleFonts.manropeTextTheme(base.textTheme).apply(
        bodyColor: ivoryButton,
        displayColor: ivoryButton,
      ),
      colorScheme: const ColorScheme.dark(
        surface: darkCard,
        primary: ivoryButton,
        onPrimary: pureBlack,
        onSurface: ivoryButton,
      ),
      filledButtonTheme: FilledButtonThemeData(
        style: FilledButton.styleFrom(
          backgroundColor: ivoryButton,
          foregroundColor: pureBlack,
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
        ),
      ),
    );
  }
}`;

const RUST_CODE = `// backend/rust/src/http_server.rs
// High-throughput zero-copy local HTTP Range bridge + QUIC/BLE core
use axum::{
    body::Body,
    extract::{Path, Query, State},
    http::{header, HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    routing::get,
    Router,
};
use serde::Deserialize;

#[derive(Deserialize)]
pub struct DownloadQuery {
    pub pin: Option<String>,
}

pub async fn start_local_http_bridge(state: crate::AppState, port: u16) -> anyhow::Result<()> {
    let app = Router::new()
        .route("/d/:token/:filename", get(stream_file_with_ranges))
        .with_state(state);

    let listener = tokio::net::TcpListener::bind(("0.0.0.0", port)).await?;
    axum::serve(listener, app).await?;
    Ok(())
}

async fn stream_file_with_ranges(
    State(state): State<crate::AppState>,
    Path((token, _)): Path<(String, String)>,
    Query(query): Query<DownloadQuery>,
    headers: HeaderMap,
) -> impl IntoResponse {
    // Validates token/PIN and streams arbitrary multi-GB files with HTTP 206 Range support
    // Full source located in /backend/rust/src/http_server.rs
    let _ = (state, token, query, headers);
    Response::builder().status(StatusCode::OK).body(Body::empty()).unwrap()
}`;

const LARAVEL_CODE = `<?php
// backend/laravel/routes/api.php
use App\\Http\\Controllers\\DevicePairingController;
use App\\Http\\Controllers\\TransferSessionController;
use Illuminate\\Support\\Facades\\Route;

Route::prefix('v1')->group(function () {
    Route::get('/docs/openapi.json', fn () => response()->file(base_path('../openapi.json')));
    Route::post('/devices/announce', [DevicePairingController::class, 'announce']);
    Route::get('/devices/nearby', [DevicePairingController::class, 'nearby']);
    Route::post('/devices/pair', [DevicePairingController::class, 'requestPair']);
    Route::post('/devices/pair/accept', [DevicePairingController::class, 'acceptPair']);
    Route::post('/transfers/session', [TransferSessionController::class, 'createSession']);
    Route::post('/transfers/{session}/accept', [TransferSessionController::class, 'accept']);
    Route::post('/links/{token}/verify', [TransferSessionController::class, 'verifyPin']);
});`;

export function StackBlueprintView() {
  const [tab, setTab] = useState<StackTab>('flutter');
  const [copied, setCopied] = useState(false);

  const code = tab === 'flutter' ? FLUTTER_CODE : tab === 'rust' ? RUST_CODE : LARAVEL_CODE;

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-[#E2DDD2] dark:border-[#1F1F1E]">
        <div>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-[#111110] dark:text-[#F5F1E8]">
            Monorepo Architecture &amp; API Docs
          </h1>
          <p className="text-sm text-[#6B675E] dark:text-[#9A958B] mt-1">
            Organized into /backend (Rust, Laravel, Node bridge, OpenAPI), /mobile (Flutter), and /web (React).
          </p>
        </div>

        <a
          href="/api/docs/"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-xl bg-[#0B0B0A] text-[#F7F4ED] hover:bg-[#232320] dark:bg-[#F5F1E8] dark:text-[#000000] dark:hover:bg-[#E7E0D0] transition-colors whitespace-nowrap shrink-0"
        >
          <ExternalLink className="w-3.5 h-3.5" />
          <span>Open Swagger UI (/api/docs)</span>
        </a>
      </div>

      {/* 3-Layer Stack Overview */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="p-5 rounded-2xl border border-[#E2DDD2] dark:border-[#1F1F1E] bg-[#FAF8F3] dark:bg-[#0A0A0A] space-y-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#111110] dark:text-[#F5F1E8]">
            <Smartphone className="w-4 h-4" />
            <span>/mobile (Flutter)</span>
          </div>
          <p className="text-xs text-[#6B675E] dark:text-[#9A958B] leading-relaxed">
            Cross-platform Windows, macOS, Linux, iOS, and Android client with Manrope typography, adaptive radar UI, QR sharing, and Rust FFI client.
          </p>
        </div>

        <div className="p-5 rounded-2xl border border-[#E2DDD2] dark:border-[#1F1F1E] bg-[#FAF8F3] dark:bg-[#0A0A0A] space-y-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#111110] dark:text-[#F5F1E8]">
            <Layers className="w-4 h-4" />
            <span>/backend/rust &amp; /backend/node</span>
          </div>
          <p className="text-xs text-[#6B675E] dark:text-[#9A958B] leading-relaxed">
            Rust Tokio/Axum/Quinn/BLE high-speed transfer engine alongside the Node Express + WebSocket bridge powering the web workspace.
          </p>
        </div>

        <div className="p-5 rounded-2xl border border-[#E2DDD2] dark:border-[#1F1F1E] bg-[#FAF8F3] dark:bg-[#0A0A0A] space-y-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#111110] dark:text-[#F5F1E8]">
            <Server className="w-4 h-4" />
            <span>/backend/laravel &amp; /web</span>
          </div>
          <p className="text-xs text-[#6B675E] dark:text-[#9A958B] leading-relaxed">
            Laravel API routes, device pairing controllers, and migrations paired with the React web prototype under /web.
          </p>
        </div>
      </div>

      {/* Workspace Directory Map */}
      <div className="p-5 rounded-2xl border border-[#E2DDD2] dark:border-[#1F1F1E] bg-[#FAF8F3] dark:bg-[#0A0A0A] space-y-3">
        <div className="flex items-center gap-2 text-xs font-semibold text-[#111110] dark:text-[#F5F1E8]">
          <FolderTree className="w-4 h-4" />
          <span>Monorepo Directory Tree</span>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs font-mono-tabular text-[#6B675E] dark:text-[#9A958B]">
          <div className="space-y-1">
            <div className="font-semibold text-[#111110] dark:text-[#F5F1E8]">backend/</div>
            <div>├── rust/Cargo.toml</div>
            <div>├── rust/src/lib.rs</div>
            <div>├── rust/src/chunk_engine.rs</div>
            <div>├── rust/src/http_server.rs</div>
            <div>├── rust/src/discovery.rs</div>
            <div>├── rust/src/ble_handoff.rs</div>
            <div>├── laravel/routes/api.php</div>
            <div>├── laravel/app/Http/Controllers/</div>
            <div>├── laravel/database/migrations/</div>
            <div>├── node/server.ts</div>
            <div>└── openapi.json (Swagger UI)</div>
          </div>
          <div className="space-y-1">
            <div className="font-semibold text-[#111110] dark:text-[#F5F1E8]">mobile/</div>
            <div>├── pubspec.yaml</div>
            <div>├── lib/main.dart</div>
            <div>├── lib/theme/sagesend_theme.dart</div>
            <div>├── lib/models/transfer_models.dart</div>
            <div>├── lib/services/transfer_engine_client.dart</div>
            <div>├── lib/widgets/pair_device_sheet.dart</div>
            <div>├── lib/screens/radar_home_screen.dart</div>
            <div>├── lib/screens/http_links_screen.dart</div>
            <div>└── lib/screens/clipboard_beam_screen.dart</div>
          </div>
          <div className="space-y-1">
            <div className="font-semibold text-[#111110] dark:text-[#F5F1E8]">web/</div>
            <div>├── index.html</div>
            <div>└── src/</div>
            <div>    ├── App.tsx</div>
            <div>    ├── main.tsx</div>
            <div>    ├── index.css</div>
            <div>    ├── types/transfer.ts</div>
            <div>    ├── utils/format.ts</div>
            <div>    └── components/</div>
          </div>
        </div>
      </div>

      {/* Code Explorer */}
      <div className="rounded-2xl border border-[#E2DDD2] dark:border-[#1F1F1E] bg-[#FAF8F3] dark:bg-[#0A0A0A] overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-[#E2DDD2] dark:border-[#1F1F1E]">
          <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#EFEAE0] dark:bg-[#000000] border border-[#E2DDD2] dark:border-[#1F1F1E]">
            {(
              [
                { id: 'flutter', label: 'mobile/ (Flutter)' },
                { id: 'rust', label: 'backend/rust/' },
                { id: 'laravel', label: 'backend/laravel/' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                  tab === item.id
                    ? 'bg-[#0B0B0A] text-[#F7F4ED] dark:bg-[#F5F1E8] dark:text-[#000000]'
                    : 'text-[#6B675E] dark:text-[#9A958B] hover:text-[#111110] dark:hover:text-[#F5F1E8]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={copyCode}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#D5CFC2] dark:border-[#262624] text-[#111110] dark:text-[#F5F1E8] hover:bg-[#EFEAE0] dark:hover:bg-[#141414] cursor-pointer"
          >
            {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copied ? 'Copied' : 'Copy Code'}</span>
          </button>
        </div>

        <pre className="p-5 overflow-x-auto text-xs leading-relaxed font-mono-tabular text-[#111110] dark:text-[#F5F1E8] bg-[#F7F4ED] dark:bg-[#000000]">
          <code>{code}</code>
        </pre>
      </div>
    </div>
  );
}

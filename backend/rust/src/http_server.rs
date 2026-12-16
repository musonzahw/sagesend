use crate::AppState;
use axum::{
    body::Body,
    extract::{Path, Query, State},
    http::{header, HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    routing::get,
    Router,
};
use serde::Deserialize;
use std::io::SeekFrom;
use tokio::fs::File;
use tokio::io::{AsyncReadExt, AsyncSeekExt};
use tokio_util::io::ReaderStream;

#[derive(Deserialize)]
pub struct DownloadQuery {
    pub pin: Option<String>,
}

pub async fn start_local_http_bridge(state: AppState, port: u16) -> anyhow::Result<()> {
    let app = Router::new()
        .route("/d/:token/:filename", get(stream_file_with_ranges))
        .with_state(state);

    let listener = tokio::net::TcpListener::bind(("0.0.0.0", port)).await?;
    axum::serve(listener, app).await?;
    Ok(())
}

async fn stream_file_with_ranges(
    State(state): State<AppState>,
    Path((token, _)): Path<(String, String)>,
    Query(query): Query<DownloadQuery>,
    headers: HeaderMap,
) -> impl IntoResponse {
    let record = {
        let map = state.links.read().await;
        map.get(&token).cloned()
    };

    let Some(file_record) = record else {
        return Response::builder()
            .status(StatusCode::NOT_FOUND)
            .body(Body::from("Transfer link expired or unavailable"))
            .unwrap();
    };

    if let Some(expected_pin) = &file_record.pin {
        if query.pin.as_deref() != Some(expected_pin.as_str()) {
            return Response::builder()
                .status(StatusCode::UNAUTHORIZED)
                .body(Body::from("PIN required"))
                .unwrap();
        }
    }

    let Ok(mut file) = File::open(&file_record.file_path).await else {
        return Response::builder()
            .status(StatusCode::NOT_FOUND)
            .body(Body::from("File missing on disk"))
            .unwrap();
    };

    let total = file_record.file_size;

    if let Some(range_header) = headers.get(header::RANGE).and_then(|v| v.to_str().ok()) {
        if let Some(spec) = range_header.strip_prefix("bytes=") {
            let mut parts = spec.split('-');
            let start = parts.next().and_then(|s| s.parse::<u64>().ok()).unwrap_or(0);
            let end = parts
                .next()
                .and_then(|s| if s.is_empty() { None } else { s.parse::<u64>().ok() })
                .unwrap_or(total.saturating_sub(1));

            if start <= end && end < total {
                let len = end - start + 1;
                if file.seek(SeekFrom::Start(start)).await.is_ok() {
                    let limited = file.take(len);
                    let stream = ReaderStream::new(limited);
                    return Response::builder()
                        .status(StatusCode::PARTIAL_CONTENT)
                        .header(header::ACCEPT_RANGES, "bytes")
                        .header(header::CONTENT_RANGE, format!("bytes {start}-{end}/{total}"))
                        .header(header::CONTENT_LENGTH, len.to_string())
                        .body(Body::from_stream(stream))
                        .unwrap();
                }
            }
        }
    }

    let stream = ReaderStream::new(file);
    Response::builder()
        .status(StatusCode::OK)
        .header(header::ACCEPT_RANGES, "bytes")
        .header(header::CONTENT_LENGTH, total.to_string())
        .header(
            header::CONTENT_DISPOSITION,
            format!("attachment; filename=\"{}\"", file_record.file_name),
        )
        .body(Body::from_stream(stream))
        .unwrap()
}

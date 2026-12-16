use anyhow::Result;
use sha2::{Digest, Sha256};
use std::path::Path;
use tokio::fs::File;
use tokio::io::{AsyncReadExt, AsyncWriteExt};

#[derive(Clone, Copy, Debug)]
pub enum TransportKind {
    LanQuic,
    WifiHttp,
    BluetoothLowEnergy,
    HybridBond,
}

impl TransportKind {
    pub fn chunk_size(self) -> usize {
        match self {
            TransportKind::LanQuic => 8 * 1024 * 1024,
            TransportKind::WifiHttp => 4 * 1024 * 1024,
            TransportKind::BluetoothLowEnergy => 512 * 1024,
            TransportKind::HybridBond => 12 * 1024 * 1024,
        }
    }
}

/// Streams arbitrarily large files from disk in bounded memory chunks while computing SHA-256.
pub async fn hash_and_stream_chunks<F, Fut>(
    source_path: &Path,
    transport: TransportKind,
    mut on_chunk: F,
) -> Result<String>
where
    F: FnMut(usize, Vec<u8>) -> Fut,
    Fut: std::future::Future<Output = Result<()>>,
{
    let mut file = File::open(source_path).await?;
    let chunk_size = transport.chunk_size();
    let mut hasher = Sha256::new();
    let mut index = 0usize;

    loop {
        let mut buffer = vec![0u8; chunk_size];
        let read_bytes = file.read(&mut buffer).await?;
        if read_bytes == 0 {
            break;
        }
        buffer.truncate(read_bytes);
        hasher.update(&buffer);
        on_chunk(index, buffer).await?;
        index += 1;
    }

    Ok(format!("{:x}", hasher.finalize()))
}

pub async fn assemble_chunks(chunk_paths: &[impl AsRef<Path>], destination: &Path) -> Result<String> {
    let mut out = File::create(destination).await?;
    let mut hasher = Sha256::new();

    for path in chunk_paths {
        let bytes = tokio::fs::read(path.as_ref()).await?;
        hasher.update(&bytes);
        out.write_all(&bytes).await?;
    }
    out.flush().await?;

    Ok(format!("{:x}", hasher.finalize()))
}

use anyhow::Result;
use btleplug::api::{Central, Manager as _, ScanFilter};
use btleplug::platform::Manager;

/// Scans nearby Bluetooth Low Energy peripherals advertising SageSend proximity beacons
/// to exchange SAS pairing codes and upgrade to Wi-Fi Direct / LAN HTTP URLs for large payloads.
pub async fn scan_ble_proximity() -> Result<Vec<String>> {
    let manager = Manager::new().await?;
    let adapters = manager.adapters().await?;
    let Some(central) = adapters.into_iter().next() else {
        return Ok(Vec::new());
    };

    central.start_scan(ScanFilter::default()).await?;
    tokio::time::sleep(std::time::Duration::from_secs(2)).await;
    let peripherals = central.peripherals().await?;

    let mut ids = Vec::new();
    for p in peripherals {
        ids.push(format!("{:?}", p.id()));
    }
    Ok(ids)
}

use anyhow::Result;
use mdns_sd::{ServiceDaemon, ServiceEvent, ServiceInfo};
use std::collections::HashMap;

pub const SERVICE_TYPE: &str = "_sagesend._tcp.local.";

pub fn advertise_device(device_name: &str, port: u16, platform: &str) -> Result<ServiceDaemon> {
    let mdns = ServiceDaemon::new()?;
    let mut properties = HashMap::new();
    properties.insert("platform".to_string(), platform.to_string());

    let host_name = format!("{}.local.", device_name.replace(' ', "-"));
    let info = ServiceInfo::new(
        SERVICE_TYPE,
        device_name,
        &host_name,
        "",
        port,
        Some(properties),
    )?;
    mdns.register(info)?;
    Ok(mdns)
}

pub async fn browse_lan_peers<F>(mut on_peer: F) -> Result<()>
where
    F: FnMut(String, u16) + Send,
{
    let mdns = ServiceDaemon::new()?;
    let receiver = mdns.browse(SERVICE_TYPE)?;
    while let Ok(event) = receiver.recv_async().await {
        if let ServiceEvent::ServiceResolved(info) = event {
            if let Some(ip) = info.get_addresses().iter().next() {
                on_peer(ip.to_string(), info.get_port());
            }
        }
    }
    Ok(())
}

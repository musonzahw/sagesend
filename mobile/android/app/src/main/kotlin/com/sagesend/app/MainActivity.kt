package com.sagesend.app

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.wifi.WifiManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel
import java.net.Inet4Address
import java.net.NetworkInterface

class MainActivity : FlutterActivity() {
    private val channelName = "com.sagesend/hotspot"
    private val hotspotPermRequestCode = 4102
    private var localHotspotReservation: WifiManager.LocalOnlyHotspotReservation? = null
    private var pendingHotspotResult: MethodChannel.Result? = null

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)

        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, channelName).setMethodCallHandler { call, result ->
            when (call.method) {
                "openHotspotSettings" -> {
                    result.success(openTetherSettings())
                }
                "getHotspotStatus" -> {
                    result.success(readHotspotStatus())
                }
                "startLocalHotspot" -> {
                    startLocalHotspot(result)
                }
                else -> result.notImplemented()
            }
        }
    }

    private fun openTetherSettings(): Boolean {
        val candidates = listOf(
            Intent("android.settings.TETHER_SETTINGS"),
            Intent(Settings.ACTION_WIRELESS_SETTINGS),
            Intent(Settings.ACTION_WIFI_SETTINGS)
        )
        for (intent in candidates) {
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            if (intent.resolveActivity(packageManager) != null) {
                startActivity(intent)
                return true
            }
        }
        return false
    }

    private fun readHotspotStatus(): Map<String, Any?> {
        val wifiManager = applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager
        var apActive = false
        try {
            val method = wifiManager?.javaClass?.getDeclaredMethod("isWifiApEnabled")
            method?.isAccessible = true
            apActive = (method?.invoke(wifiManager) as? Boolean) == true
        } catch (_: Throwable) {
            // Restricted on some OEM builds; fall back to network interface scan below
        }

        var detectedIp: String? = null
        var detectedIface: String? = null
        try {
            val interfaces = NetworkInterface.getNetworkInterfaces()
            while (interfaces != null && interfaces.hasMoreElements()) {
                val iface = interfaces.nextElement()
                val lower = iface.name.lowercase()
                val isTetherIface = lower.contains("ap") ||
                    lower.contains("swlan") ||
                    lower.contains("rndis") ||
                    lower.contains("tether") ||
                    lower.contains("bridge")
                val addrs = iface.inetAddresses
                while (addrs.hasMoreElements()) {
                    val addr = addrs.nextElement()
                    if (addr is Inet4Address && !addr.isLoopbackAddress) {
                        val ip = addr.hostAddress ?: continue
                        val isHotspotSubnet = ip.startsWith("192.168.43.") ||
                            ip.startsWith("172.20.10.") ||
                            ip.startsWith("192.168.137.")
                        if (isTetherIface || isHotspotSubnet) {
                            detectedIp = ip
                            detectedIface = iface.name
                            apActive = true
                            break
                        }
                    }
                }
                if (detectedIp != null) break
            }
        } catch (_: Throwable) {
            // Ignore interface enumeration errors
        }

        val reservationSsid = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            localHotspotReservation?.softApConfiguration?.ssid
        } else {
            @Suppress("DEPRECATION")
            localHotspotReservation?.wifiConfiguration?.SSID
        }

        return mapOf(
            "active" to apActive,
            "ssid" to reservationSsid,
            "ip" to detectedIp,
            "interfaceName" to detectedIface
        )
    }

    private fun requiredHotspotPermission(): String {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            Manifest.permission.NEARBY_WIFI_DEVICES
        } else {
            Manifest.permission.ACCESS_FINE_LOCATION
        }
    }

    private fun startLocalHotspot(result: MethodChannel.Result) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            result.error("UNSUPPORTED_SDK", "LocalOnlyHotspot requires Android 8.0 (API 26) or higher.", null)
            return
        }

        val perm = requiredHotspotPermission()
        if (checkSelfPermission(perm) != PackageManager.PERMISSION_GRANTED) {
            pendingHotspotResult?.error("CANCELLED", "Superseded by another hotspot request.", null)
            pendingHotspotResult = result
            requestPermissions(arrayOf(perm), hotspotPermRequestCode)
            return
        }

        launchLocalOnlyHotspot(result)
    }

    private fun launchLocalOnlyHotspot(result: MethodChannel.Result) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            result.error("UNSUPPORTED_SDK", "LocalOnlyHotspot requires Android 8.0 (API 26) or higher.", null)
            return
        }

        val wifiManager = applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager
        if (wifiManager == null) {
            result.error("UNAVAILABLE", "WifiManager unavailable.", null)
            return
        }

        localHotspotReservation?.close()
        wifiManager.startLocalOnlyHotspot(
            object : WifiManager.LocalOnlyHotspotCallback() {
                override fun onStarted(reservation: WifiManager.LocalOnlyHotspotReservation) {
                    localHotspotReservation = reservation
                    val ssid = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                        reservation.softApConfiguration.ssid
                    } else {
                        @Suppress("DEPRECATION")
                        reservation.wifiConfiguration?.SSID
                    }
                    val passphrase = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                        reservation.softApConfiguration.passphrase
                    } else {
                        @Suppress("DEPRECATION")
                        reservation.wifiConfiguration?.preSharedKey
                    }
                    result.success(
                        mapOf(
                            "ssid" to ssid,
                            "password" to (passphrase ?: ""),
                            "gatewayIp" to "192.168.43.1:2001"
                        )
                    )
                }

                override fun onFailed(reason: Int) {
                    result.error("HOTSPOT_FAILED", "LocalOnlyHotspot failed with code $reason", null)
                }
            },
            Handler(Looper.getMainLooper())
        )
    }

    override fun onRequestPermissionsResult(
        requestCode: Int,
        permissions: Array<out String>,
        grantResults: IntArray
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == hotspotPermRequestCode) {
            val pending = pendingHotspotResult
            pendingHotspotResult = null
            if (pending != null) {
                if (grantResults.isNotEmpty() && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
                    launchLocalOnlyHotspot(pending)
                } else {
                    pending.error("PERMISSION_DENIED", "Nearby Wi-Fi / Location permission denied.", null)
                }
            }
        }
    }

    override fun onDestroy() {
        localHotspotReservation?.close()
        super.onDestroy()
    }
}

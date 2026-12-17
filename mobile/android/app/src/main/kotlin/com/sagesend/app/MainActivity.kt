package com.sagesend.app

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.net.Uri
import android.net.wifi.WifiNetworkSpecifier
import android.net.wifi.WifiManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.DocumentsContract
import android.provider.Settings
import android.webkit.MimeTypeMap
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.net.Inet4Address
import java.net.NetworkInterface

class MainActivity : FlutterActivity() {
    private val channelName = "com.sagesend/hotspot"
    private val hotspotPermRequestCode = 4102
    private val saveFolderRequestCode = 4103
    private val wifiConnectPermissionRequestCode = 4104
    private var localHotspotReservation: WifiManager.LocalOnlyHotspotReservation? = null
    private var pendingHotspotResult: MethodChannel.Result? = null
    private var pendingFileSave: PendingFileSave? = null
    private var pendingWifiJoin: PendingWifiJoin? = null
    private var wifiNetworkCallback: ConnectivityManager.NetworkCallback? = null
    private var boundWifiNetwork: Network? = null
    private var pendingDeepLink: String? = null
    private var discoveryMulticastLock: WifiManager.MulticastLock? = null

    private data class PendingFileSave(
        val url: String,
        val fileName: String,
        val result: MethodChannel.Result
    )

    private data class PendingWifiJoin(
        val ssid: String,
        val password: String,
        val security: String,
        val result: MethodChannel.Result
    )

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)

        pendingDeepLink = intent?.data?.toString()
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, channelName).setMethodCallHandler { call, result ->
            when (call.method) {
                "getInitialDeepLink" -> {
                    result.success(pendingDeepLink)
                    pendingDeepLink = null
                }
                "openHotspotSettings" -> {
                    result.success(openTetherSettings())
                }
                "getHotspotStatus" -> {
                    result.success(readHotspotStatus())
                }
                "startLocalHotspot" -> {
                    startLocalHotspot(result)
                }
                "saveUrlToPickedFolder" -> {
                    saveUrlToPickedFolder(call, result)
                }
                "connectToWifi" -> {
                    connectToWifi(call, result)
                }
                else -> result.notImplemented()
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        val deepLink = intent.data?.toString() ?: return
        pendingDeepLink = deepLink
        flutterEngine?.let { engine ->
            MethodChannel(engine.dartExecutor.binaryMessenger, channelName)
                .invokeMethod("deepLink", deepLink)
        }
    }

    override fun onStart() {
        super.onStart()
        acquireDiscoveryMulticastLock()
    }

    override fun onStop() {
        releaseDiscoveryMulticastLock()
        super.onStop()
    }

    private fun acquireDiscoveryMulticastLock() {
        val wifiManager = applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager
            ?: return
        val lock = discoveryMulticastLock ?: wifiManager.createMulticastLock("SageSendDiscovery").also {
            it.setReferenceCounted(false)
            discoveryMulticastLock = it
        }
        if (!lock.isHeld) lock.acquire()
    }

    private fun releaseDiscoveryMulticastLock() {
        discoveryMulticastLock?.let { if (it.isHeld) it.release() }
    }

    private fun saveUrlToPickedFolder(
        call: io.flutter.plugin.common.MethodCall,
        result: MethodChannel.Result
    ) {
        val url = call.argument<String>("url")?.trim()
        val requestedName = call.argument<String>("fileName")?.trim()
        if (url.isNullOrEmpty() || requestedName.isNullOrEmpty()) {
            result.error("INVALID_SAVE_REQUEST", "A valid download URL and filename are required.", null)
            return
        }
        val parsedUrl = Uri.parse(url)
        if (
            (parsedUrl.scheme != "http" && parsedUrl.scheme != "https") ||
            parsedUrl.host.isNullOrEmpty()
        ) {
            result.error("INVALID_SAVE_REQUEST", "A valid download URL and filename are required.", null)
            return
        }
        if (pendingFileSave != null) {
            result.error("SAVE_IN_PROGRESS", "Finish the current folder selection first.", null)
            return
        }

        val safeName = requestedName.replace(Regex("[\\\\/:*?\"<>|\\u0000-\\u001F]"), "_")
            .ifEmpty { "received-file" }
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).apply {
            addFlags(
                Intent.FLAG_GRANT_READ_URI_PERMISSION or
                    Intent.FLAG_GRANT_WRITE_URI_PERMISSION
            )
        }
        pendingFileSave = PendingFileSave(url, safeName, result)
        try {
            startActivityForResult(intent, saveFolderRequestCode)
        } catch (error: Exception) {
            pendingFileSave = null
            result.error("FOLDER_PICKER_UNAVAILABLE", error.message, null)
        }
    }

    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode != saveFolderRequestCode) return

        val request = pendingFileSave ?: return
        pendingFileSave = null
        val treeUri = data?.data
        if (resultCode != RESULT_OK || treeUri == null) {
            request.result.success(null)
            return
        }

        Thread({
            saveUrlIntoTree(treeUri, request)
        }, "SageSend file save").start()
    }

    private fun saveUrlIntoTree(treeUri: Uri, request: PendingFileSave) {
        var connection: HttpURLConnection? = null
        var createdFile: Uri? = null
        try {
            val documentId = DocumentsContract.getTreeDocumentId(treeUri)
            val parentUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, documentId)
            val extension = request.fileName.substringAfterLast('.', "")
            val mimeType = MimeTypeMap.getSingleton()
                .getMimeTypeFromExtension(extension.lowercase()) ?: "application/octet-stream"
            createdFile = DocumentsContract.createDocument(
                contentResolver,
                parentUri,
                mimeType,
                request.fileName
            ) ?: throw IOException("Could not create the file in the selected folder.")

            connection = (URL(request.url).openConnection() as HttpURLConnection).apply {
                connectTimeout = 15000
                readTimeout = 60000
                instanceFollowRedirects = true
                requestMethod = "GET"
            }
            val statusCode = connection.responseCode
            if (statusCode !in 200..299) {
                throw IOException("The download server returned HTTP $statusCode.")
            }

            val output = contentResolver.openOutputStream(createdFile, "w")
                ?: throw IOException("Could not open the file in the selected folder.")
            output.use { destination ->
                connection.inputStream.use { source ->
                    source.copyTo(destination, 64 * 1024)
                }
            }
            runOnUiThread { request.result.success(request.fileName) }
        } catch (error: Exception) {
            createdFile?.let { DocumentsContract.deleteDocument(contentResolver, it) }
            runOnUiThread {
                request.result.error(
                    "SAVE_FAILED",
                    error.message ?: "Could not save the received file.",
                    null
                )
            }
        } finally {
            connection?.disconnect()
        }
    }

    private fun connectToWifi(
        call: io.flutter.plugin.common.MethodCall,
        result: MethodChannel.Result
    ) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            result.error(
                "WIFI_JOIN_UNSUPPORTED",
                "Android 10 or later is required for in-app Wi-Fi joining. Join the network in Settings.",
                null
            )
            return
        }

        val ssid = call.argument<String>("ssid")?.trim()
        val password = call.argument<String>("password") ?: ""
        val security = call.argument<String>("security") ?: "WPA"
        if (ssid.isNullOrEmpty() || (security != "nopass" && password.length < 8)) {
            result.error("INVALID_WIFI_PROFILE", "A valid SSID and Wi-Fi password are required.", null)
            return
        }
        if (pendingWifiJoin != null) {
            result.error("WIFI_JOIN_IN_PROGRESS", "A Wi-Fi connection request is already active.", null)
            return
        }

        val permission = requiredHotspotPermission()
        if (checkSelfPermission(permission) != PackageManager.PERMISSION_GRANTED) {
            pendingWifiJoin = PendingWifiJoin(ssid, password, security, result)
            requestPermissions(arrayOf(permission), wifiConnectPermissionRequestCode)
            return
        }
        requestWifiNetwork(ssid, password, security, result)
    }

    private fun requestWifiNetwork(
        ssid: String,
        password: String,
        security: String,
        result: MethodChannel.Result
    ) {
        val connectivityManager =
            getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
        if (connectivityManager == null) {
            result.error("WIFI_SERVICE_UNAVAILABLE", "Android connectivity service is unavailable.", null)
            return
        }

        wifiNetworkCallback?.let { callback ->
            try {
                connectivityManager.unregisterNetworkCallback(callback)
            } catch (_: IllegalArgumentException) {
                // The system may already have released a previous Wi-Fi request.
            }
        }
        connectivityManager.bindProcessToNetwork(null)

        try {
            val specifierBuilder = WifiNetworkSpecifier.Builder().setSsid(ssid)
            if (security != "nopass") {
                if (security == "WPA3") {
                    specifierBuilder.setWpa3Passphrase(password)
                } else {
                    specifierBuilder.setWpa2Passphrase(password)
                }
            }

            val request = NetworkRequest.Builder()
                .addTransportType(NetworkCapabilities.TRANSPORT_WIFI)
                .setNetworkSpecifier(specifierBuilder.build())
                .build()

            var completed = false
            val callback = object : ConnectivityManager.NetworkCallback() {
                override fun onAvailable(network: Network) {
                    if (completed) return
                    completed = true
                    boundWifiNetwork = network
                    connectivityManager.bindProcessToNetwork(network)
                    runOnUiThread { result.success(true) }
                }

                override fun onUnavailable() {
                    if (completed) return
                    completed = true
                    wifiNetworkCallback = null
                    runOnUiThread {
                        result.error(
                            "WIFI_JOIN_FAILED",
                            "The Wi-Fi connection was cancelled or the network could not be joined.",
                            null
                        )
                    }
                }

                override fun onLost(network: Network) {
                    if (boundWifiNetwork == network) {
                        boundWifiNetwork = null
                        connectivityManager.bindProcessToNetwork(null)
                    }
                }
            }
            wifiNetworkCallback = callback
            connectivityManager.requestNetwork(request, callback, 30000)
        } catch (error: SecurityException) {
            result.error("WIFI_PERMISSION_DENIED", error.message, null)
        } catch (error: IllegalArgumentException) {
            result.error("INVALID_WIFI_PROFILE", error.message, null)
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
                val isTetherIface = lower.matches(
                    Regex("^(ap\\d*|softap\\d*|swlan\\d*|rndis\\d*|tether\\d*|bridge\\d*)$")
                )
                val addrs = iface.inetAddresses
                while (addrs.hasMoreElements()) {
                    val addr = addrs.nextElement()
                    if (addr is Inet4Address && !addr.isLoopbackAddress) {
                        val ip = addr.hostAddress ?: continue
                        val isHotspotGateway = ip == "192.168.43.1" ||
                            ip == "172.20.10.1" ||
                            ip == "192.168.137.1"
                        if (isTetherIface || isHotspotGateway) {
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
        when (requestCode) {
            hotspotPermRequestCode -> {
                val pending = pendingHotspotResult
                pendingHotspotResult = null
                if (pending != null) {
                    if (grantResults.isNotEmpty() &&
                        grantResults[0] == PackageManager.PERMISSION_GRANTED
                    ) {
                        launchLocalOnlyHotspot(pending)
                    } else {
                        pending.error(
                            "PERMISSION_DENIED",
                            "Nearby Wi-Fi / Location permission denied.",
                            null
                        )
                    }
                }
            }
            wifiConnectPermissionRequestCode -> {
                val pending = pendingWifiJoin
                pendingWifiJoin = null
                if (pending != null) {
                    if (grantResults.isNotEmpty() &&
                        grantResults[0] == PackageManager.PERMISSION_GRANTED
                    ) {
                        requestWifiNetwork(
                            pending.ssid,
                            pending.password,
                            pending.security,
                            pending.result
                        )
                    } else {
                        pending.result.error(
                            "WIFI_PERMISSION_DENIED",
                            "Nearby Wi-Fi permission was denied.",
                            null
                        )
                    }
                }
            }
        }
    }

    override fun onDestroy() {
        releaseDiscoveryMulticastLock()
        val connectivityManager =
            getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
        wifiNetworkCallback?.let { callback ->
            try {
                connectivityManager?.unregisterNetworkCallback(callback)
            } catch (_: IllegalArgumentException) {
                // The network callback may already have been removed by Android.
            }
        }
        connectivityManager?.bindProcessToNetwork(null)
        localHotspotReservation?.close()
        super.onDestroy()
    }
}

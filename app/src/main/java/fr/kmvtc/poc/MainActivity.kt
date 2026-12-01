package fr.kmvtc.poc

import android.Manifest
import android.app.Activity
import android.app.AlertDialog
import android.bluetooth.BluetoothManager
import android.content.ContentValues
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.Typeface
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.provider.MediaStore
import android.provider.Settings
import android.view.Gravity
import android.view.View
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * Écran unique de la preuve de concept : état du suivi, km du jour, trajets,
 * événements (coupures, trous GPS) et réglages / autorisations.
 */
class MainActivity : Activity() {

    companion object { const val EXTRA_AUTOSTART = "autostart" }

    private val handler = Handler(Looper.getMainLooper())
    private lateinit var root: LinearLayout
    private val hm = SimpleDateFormat("HH:mm", Locale.FRANCE)
    private val dhm = SimpleDateFormat("dd/MM HH:mm", Locale.FRANCE)

    private val refresher = object : Runnable {
        override fun run() { render(); handler.postDelayed(this, 5_000L) }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        TrackingService.ensureChannels(this)
        root = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(dp(16), dp(16), dp(16), dp(32)) }
        setContentView(ScrollView(this).apply { addView(root) })
        handleAutostart(intent)
    }

    override fun onNewIntent(intent: Intent) { super.onNewIntent(intent); handleAutostart(intent) }

    private fun handleAutostart(i: Intent?) {
        if (i?.getBooleanExtra(EXTRA_AUTOSTART, false) == true && !Prefs.tracking(this)) {
            startTracking("Auris")
        }
    }

    override fun onResume() { super.onResume(); Bubble.setAppVisible(this, true); handler.post(refresher) }
    override fun onDestroy() { Bubble.setAppVisible(this, false); super.onDestroy() }
    override fun onPause() { handler.removeCallbacks(refresher); Bubble.setAppVisible(this, false); super.onPause() }

    // ---------- Affichage ----------

    private fun render() {
        root.removeAllViews()
        val db = Db.get(this)
        val now = System.currentTimeMillis()
        val tracking = Prefs.tracking(this)

        title("Tracker · version test")

        // État du suivi (voyant santé)
        val fix = Prefs.lastFix(this)
        val fixAge = if (fix == 0L) -1L else (now - fix) / 1000
        val (color, health) = when {
            !tracking -> Color.GRAY to "Suivi arrêté"
            fixAge in 0..120 -> Color.rgb(22, 150, 70) to "Suivi actif · GPS OK (il y a ${fixAge} s)"
            fixAge < 0 -> Color.rgb(230, 140, 0) to "Suivi actif · en attente du GPS"
            else -> Color.rgb(230, 140, 0) to "Suivi actif · pas de GPS depuis ${fixAge / 60} min (normal à l'arrêt)"
        }
        card {
            text("●  $health", 17f, bold = true, color = color)
            if (tracking) {
                text("Depuis ${dhm.format(Date(Prefs.since(this)))} · véhicule : ${Prefs.vehicle(this)} · mode : ${Prefs.modeLabel(Prefs.mode(this))}")
            }
        }

        // Km du jour
        val byMode = db.kmByMode(TrackingService.startOfToday())
        card {
            text("Aujourd'hui : ${km(byMode.values.sum())}", 22f, bold = true)
            text("Auto (VTC/Perso) ${km(byMode["auto"])} · tri VTC/Perso à la clôture")
            text("Assistance ${km(byMode["asg"])} · Perso ${km(byMode["per"])}")
        }

        // Boutons de mode + démarrer / arrêter
        val modes = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
        for (m in listOf("auto", "asg", "per")) {
            modes.addView(Button(this).apply {
                text = (if (tracking && Prefs.mode(this@MainActivity) == m) "● " else "") + Prefs.modeLabel(m)
                setOnClickListener {
                    if (!has(Manifest.permission.ACCESS_FINE_LOCATION)) { startTracking("Auris"); return@setOnClickListener }
                    TrackingService.send(this@MainActivity, TrackingService.ACTION_MODE, m)
                    handler.postDelayed({ render() }, 400)
                }
            }, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
        }
        root.addView(modes)
        root.addView(Button(this).apply {
            text = if (tracking) "ARRÊTER LE SUIVI" else "DÉMARRER LE SUIVI"
            textSize = 18f
            setOnClickListener { if (tracking) confirmStop() else chooseVehicleAndStart() }
        })

        // Trajets du jour
        section("Trajets d'aujourd'hui (touche pour changer le mode)")
        val trips = db.tripsSince(TrackingService.startOfToday())
        if (trips.isEmpty()) text("Aucun trajet pour l'instant.")
        for (t in trips) {
            val changed = if (t.mode != t.origMode) " (corrigé, était ${Prefs.modeLabel(t.origMode)})" else ""
            val live = if (!t.closed) " · en cours" else ""
            val other = if (t.vehicle != "Auris") " · autre véhicule" else ""
            text("${hm.format(Date(t.start))}–${hm.format(Date(t.end))}  ${km(t.km)}  ${Prefs.modeLabel(t.mode)}$changed$other$live").apply {
                setPadding(0, dp(8), 0, dp(8))
                setOnClickListener { changeTripMode(t) }
            }
        }

        // Événements (preuves des coupures)
        section("Journal (7 derniers jours)")
        val evs = db.eventsSince(now - 7 * 86_400_000L)
        if (evs.isEmpty()) text("Rien à signaler.")
        for (e in evs) {
            val c = if (e.type in setOf("coupure", "trou_gps", "erreur", "auto_refuse", "gps")) Color.rgb(200, 60, 40) else Color.DKGRAY
            text("${dhm.format(Date(e.t))}  ${e.detail}", 13f, color = c)
        }

        // Réglages
        section("Réglages")
        val car = Prefs.carName(this)
        button("Voiture Bluetooth : ${car ?: "non choisie"}") { chooseCar() }
        button(mark(has(Manifest.permission.ACCESS_FINE_LOCATION)) + "Localisation") {
            requestPermissions(arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION), 1)
        }
        button(mark(has(Manifest.permission.ACCESS_BACKGROUND_LOCATION)) + "Localisation « Toujours autoriser »") { askBackground() }
        if (Build.VERSION.SDK_INT >= 33) {
            button(mark(has(Manifest.permission.POST_NOTIFICATIONS)) + "Notifications") {
                requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 3)
            }
        }
        if (Build.VERSION.SDK_INT >= 31) {
            button(mark(has(Manifest.permission.BLUETOOTH_CONNECT)) + "Bluetooth (appareils à proximité)") {
                requestPermissions(arrayOf(Manifest.permission.BLUETOOTH_CONNECT), 4)
            }
        }
        button(mark(Settings.canDrawOverlays(this)) + "Bulle flottante : autoriser l'affichage par-dessus les autres applis") {
            startActivity(Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:$packageName")))
        }
        button("Bulle flottante : " + (if (Prefs.bubble(this)) "activée (toucher pour désactiver)" else "désactivée (toucher pour activer)")) {
            Prefs.setBubble(this, !Prefs.bubble(this)); render()
        }
        val pm = getSystemService(PowerManager::class.java)
        button(mark(pm.isIgnoringBatteryOptimizations(packageName)) + "Batterie « Non restreinte »") { askBattery() }
        button("Exporter tous les trajets (CSV dans Téléchargements)") { exportCsv() }
        text("Version ${packageManager.getPackageInfo(packageName, 0).versionName}", 12f, color = Color.GRAY)
    }

    // ---------- Actions ----------

    private fun startTracking(vehicle: String) {
        if (!has(Manifest.permission.ACCESS_FINE_LOCATION)) {
            Toast.makeText(this, "Autorise d'abord la localisation (Réglages en bas)", Toast.LENGTH_LONG).show()
            return
        }
        try { TrackingService.start(this, vehicle) } catch (e: Exception) {
            Toast.makeText(this, "Démarrage impossible : ${e.message}", Toast.LENGTH_LONG).show()
        }
        handler.postDelayed({ render() }, 500)
    }

    private fun chooseVehicleAndStart() {
        AlertDialog.Builder(this).setTitle("Quel véhicule ?")
            .setItems(arrayOf("Auris (compte pour les IK)", "Autre véhicule (exclu des IK)")) { _, w ->
                startTracking(if (w == 0) "Auris" else "Autre")
            }.show()
    }

    private fun confirmStop() {
        AlertDialog.Builder(this).setTitle("Arrêter le suivi ?")
            .setMessage("Les km ne seront plus comptés jusqu'au prochain démarrage.")
            .setPositiveButton("Arrêter") { _, _ ->
                TrackingService.send(this, TrackingService.ACTION_STOP)
                handler.postDelayed({ render() }, 500)
            }
            .setNegativeButton("Annuler", null).show()
    }

    private fun changeTripMode(t: Trip) {
        val modes = arrayOf("auto", "asg", "per")
        AlertDialog.Builder(this).setTitle("Trajet de ${hm.format(Date(t.start))} · ${km(t.km)}")
            .setItems(modes.map { Prefs.modeLabel(it) }.toTypedArray()) { _, w ->
                Db.get(this).setTripMode(t.id, modes[w]); render()
            }.show()
    }

    private fun chooseCar() {
        if (Build.VERSION.SDK_INT >= 31 && !has(Manifest.permission.BLUETOOTH_CONNECT)) {
            requestPermissions(arrayOf(Manifest.permission.BLUETOOTH_CONNECT), 4); return
        }
        val adapter = getSystemService(BluetoothManager::class.java)?.adapter
        val devices = try { adapter?.bondedDevices?.toList().orEmpty() } catch (_: SecurityException) { emptyList() }
        if (devices.isEmpty()) {
            Toast.makeText(this, "Aucun appareil Bluetooth appairé. Appaire d'abord la voiture.", Toast.LENGTH_LONG).show()
            return
        }
        val names = devices.map { d -> (try { d.name } catch (_: SecurityException) { null }) ?: d.address }
        AlertDialog.Builder(this).setTitle("Bluetooth de la voiture")
            .setItems(names.toTypedArray()) { _, w ->
                Prefs.setCar(this, devices[w].address, names[w])
                Db.get(this).event("reglage", "Voiture Bluetooth : ${names[w]}")
                render()
            }.show()
    }

    private fun askBackground() {
        if (!has(Manifest.permission.ACCESS_FINE_LOCATION)) {
            Toast.makeText(this, "Autorise d'abord « Localisation »", Toast.LENGTH_LONG).show(); return
        }
        AlertDialog.Builder(this).setTitle("Localisation en arrière-plan")
            .setMessage("Sur l'écran suivant, choisis « Toujours autoriser ». Sans ça, le suivi ne peut pas démarrer tout seul.")
            .setPositiveButton("OK") { _, _ ->
                requestPermissions(arrayOf(Manifest.permission.ACCESS_BACKGROUND_LOCATION), 2)
            }.show()
    }

    private fun askBattery() {
        try {
            startActivity(Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:$packageName")))
        } catch (_: Exception) {
            startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName")))
        }
    }

    private fun exportCsv() {
        val db = Db.get(this)
        val f = SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.FRANCE)
        val sb = StringBuilder("debut;fin;km;mode;mode_origine;vehicule\n")
        for (t in db.allTrips().reversed()) {
            sb.append("${f.format(Date(t.start))};${f.format(Date(t.end))};${"%.2f".format(Locale.FRANCE, t.km)};" +
                "${Prefs.modeLabel(t.mode)};${Prefs.modeLabel(t.origMode)};${t.vehicle}\n")
        }
        val name = "km-vtc-trajets-${SimpleDateFormat("yyyyMMdd-HHmm", Locale.FRANCE).format(Date())}.csv"
        try {
            val v = ContentValues().apply {
                put(MediaStore.Downloads.DISPLAY_NAME, name)
                put(MediaStore.Downloads.MIME_TYPE, "text/csv")
                put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS)
            }
            val uri = contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v)!!
            contentResolver.openOutputStream(uri)!!.use { it.write(("﻿" + sb).toByteArray()) }
            Toast.makeText(this, "Fichier $name enregistré dans Téléchargements", Toast.LENGTH_LONG).show()
        } catch (e: Exception) {
            Toast.makeText(this, "Export impossible : ${e.message}", Toast.LENGTH_LONG).show()
        }
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        render()
    }

    // ---------- Petits outils d'affichage ----------

    private fun has(p: String) = checkSelfPermission(p) == PackageManager.PERMISSION_GRANTED
    private fun mark(ok: Boolean) = if (ok) "✓  " else "○  "
    private fun km(v: Double?) = "%.1f km".format(Locale.FRANCE, v ?: 0.0)
    private fun dp(v: Int) = (v * resources.displayMetrics.density).toInt()

    private var target: LinearLayout? = null

    private fun text(s: String, size: Float = 15f, bold: Boolean = false, color: Int? = null): TextView {
        val tv = TextView(this).apply {
            text = s; textSize = size
            if (bold) setTypeface(typeface, Typeface.BOLD)
            if (color != null) setTextColor(color)
            setPadding(0, dp(2), 0, dp(2))
        }
        (target ?: root).addView(tv)
        return tv
    }

    private fun title(s: String) { text(s, 24f, bold = true).gravity = Gravity.START }

    private fun section(s: String) {
        text(s, 17f, bold = true).setPadding(0, dp(20), 0, dp(4))
    }

    private fun button(label: String, onClick: (View) -> Unit) {
        root.addView(Button(this).apply {
            text = label; isAllCaps = false; gravity = Gravity.START or Gravity.CENTER_VERTICAL
            setOnClickListener(onClick)
        })
    }

    private fun card(block: () -> Unit) {
        val box = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(12), dp(10), dp(12), dp(10))
            setBackgroundColor(Color.argb(20, 31, 79, 209))
        }
        root.addView(box, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply {
            setMargins(0, dp(8), 0, dp(8))
        })
        target = box
        try { block() } finally { target = null }
    }
}

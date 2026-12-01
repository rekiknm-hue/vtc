package fr.kmvtc.poc

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.drawable.Icon
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import java.util.Calendar

/**
 * Service de suivi GPS au premier plan (notification permanente).
 * Il découpe les déplacements en trajets : un trajet s'arrête après 5 min d'immobilité
 * ou à chaque changement de mode.
 */
class TrackingService : Service(), LocationListener {

    companion object {
        const val ACTION_START = "start"
        const val ACTION_STOP = "stop"
        const val ACTION_MODE = "mode"
        const val ACTION_BT_OFF = "bt_off"
        const val ACTION_BT_ON = "bt_on"
        const val EXTRA_MODE = "mode"
        const val EXTRA_VEHICLE = "vehicle"
        const val CHANNEL = "suivi"
        const val CHANNEL_ALERT = "alerte"
        const val NID = 1

        private const val IDLE_CLOSE_MS = 5 * 60_000L      // fin de trajet après 5 min sans bouger
        private const val BT_STOP_DELAY_MS = 5 * 60_000L   // arrêt 5 min après la coupure Bluetooth
        private const val GAP_MS = 120_000L                // trou GPS signalé au-delà de 2 min
        private const val MAX_ACC_M = 35f                  // points trop imprécis ignorés
        private const val MIN_STEP_M = 15f                 // pas minimal (anti-tremblement)

        fun start(ctx: Context, vehicle: String) {
            val i = Intent(ctx, TrackingService::class.java)
                .setAction(ACTION_START).putExtra(EXTRA_VEHICLE, vehicle)
            ctx.startForegroundService(i)
        }

        fun send(ctx: Context, action: String, mode: String? = null) {
            val i = Intent(ctx, TrackingService::class.java).setAction(action)
            if (mode != null) i.putExtra(EXTRA_MODE, mode)
            ctx.startForegroundService(i)
        }

        fun startOfToday(): Long = Calendar.getInstance().apply {
            set(Calendar.HOUR_OF_DAY, 0); set(Calendar.MINUTE, 0)
            set(Calendar.SECOND, 0); set(Calendar.MILLISECOND, 0)
        }.timeInMillis

        fun ensureChannels(ctx: Context) {
            val nm = ctx.getSystemService(NotificationManager::class.java)
            nm.createNotificationChannel(
                NotificationChannel(CHANNEL, "Suivi des km", NotificationManager.IMPORTANCE_LOW)
            )
            nm.createNotificationChannel(
                NotificationChannel(CHANNEL_ALERT, "Alertes du suivi", NotificationManager.IMPORTANCE_HIGH)
            )
        }
    }

    private val handler = Handler(Looper.getMainLooper())
    private var lm: LocationManager? = null
    private var listening = false
    private var tripId: Long = -1
    private var lastLoc: Location? = null
    private var lastMoveAt = 0L
    private var pendingMeters = 0f

    private val tick = object : Runnable {
        override fun run() {
            val now = System.currentTimeMillis()
            Prefs.setHeartbeat(this@TrackingService, now)
            if (tripId >= 0 && now - lastMoveAt > IDLE_CLOSE_MS) closeTrip()
            updateNotification()
            Bubble.sync() // recrée la bulle si Android l'a retirée
            handler.postDelayed(this, 60_000L)
        }
    }

    private val btStop = Runnable {
        Db.get(this).event("arret_bt", "Bluetooth voiture coupé depuis 5 min")
        stopTracking()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        ensureChannels(this)
        // Toujours passer au premier plan tout de suite, sinon Android tue le service.
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(NID, buildNotification(), ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION)
            } else {
                startForeground(NID, buildNotification())
            }
        } catch (e: Exception) {
            Db.get(this).event("erreur", "Démarrage refusé par Android : ${e.javaClass.simpleName}")
            stopSelf()
            return START_NOT_STICKY
        }

        when (intent?.action) {
            ACTION_STOP -> { Db.get(this).event("arret", "Arrêt manuel"); stopTracking(); return START_NOT_STICKY }
            ACTION_MODE -> {
                val m = intent.getStringExtra(EXTRA_MODE) ?: "auto"
                if (m != Prefs.mode(this)) {
                    closeTrip() // le prochain mouvement ouvre un trajet dans le nouveau mode
                    Prefs.setMode(this, m)
                    Db.get(this).event("mode", "Mode ${Prefs.modeLabel(m)}")
                }
                if (!listening) begin(null)
            }
            ACTION_BT_OFF -> {
                if (listening) {
                    handler.removeCallbacks(btStop)
                    handler.postDelayed(btStop, BT_STOP_DELAY_MS)
                } else stopSelf()
            }
            ACTION_BT_ON -> { handler.removeCallbacks(btStop); if (!listening) begin(null) }
            // ACTION_START, ou relance par Android après une coupure (intent nul)
            else -> begin(intent?.getStringExtra(EXTRA_VEHICLE))
        }
        updateNotification()
        Bubble.refresh()
        return START_STICKY
    }

    private fun begin(vehicle: String?) {
        val db = Db.get(this)
        val now = System.currentTimeMillis()
        if (vehicle != null) Prefs.setVehicle(this, vehicle)
        if (listening) return

        // Le suivi était actif mais le service ne donnait plus signe de vie : Android l'a coupé.
        val hb = Prefs.heartbeat(this)
        if (Prefs.tracking(this) && hb > 0 && now - hb > 3 * 60_000L) {
            db.event("coupure", "Suivi coupé par Android pendant ${(now - hb) / 60_000} min", hb)
        }
        if (!Prefs.tracking(this)) {
            Prefs.setSince(this, now)
            db.event("depart", "Suivi démarré (${Prefs.vehicle(this)})")
        } else if (hb > 0 && now - hb > 3 * 60_000L) {
            db.event("reprise", "Suivi relancé")
        }
        Prefs.setTracking(this, true)
        Prefs.setHeartbeat(this, now)

        lm = getSystemService(LocationManager::class.java)
        try {
            lm?.requestLocationUpdates(LocationManager.GPS_PROVIDER, 5_000L, 10f, this, Looper.getMainLooper())
            listening = true
        } catch (e: SecurityException) {
            db.event("erreur", "Permission de localisation manquante")
            alert("Permission de localisation manquante", "Ouvre l'appli pour l'autoriser.")
        } catch (e: Exception) {
            db.event("erreur", "GPS indisponible : ${e.javaClass.simpleName}")
        }
        lastMoveAt = now
        handler.removeCallbacks(tick)
        handler.post(tick)
        Bubble.setService(this, true)
    }

    override fun onLocationChanged(l: Location) {
        if (l.hasAccuracy() && l.accuracy > MAX_ACC_M) return
        val now = System.currentTimeMillis()
        Prefs.setLastFix(this, now)
        val db = Db.get(this)
        val prev = lastLoc
        if (prev == null) { lastLoc = l; return }

        val dt = (l.time - prev.time).coerceAtLeast(1L)
        val d = prev.distanceTo(l)
        if (d / (dt / 1000f) > 70f) return  // > 250 km/h : point aberrant
        pendingMeters += d
        lastLoc = l
        if (pendingMeters < MIN_STEP_M) return

        if (tripId < 0) {
            tripId = db.openTrip(prev.time, Prefs.mode(this), Prefs.vehicle(this))
            db.addPoint(tripId, prev)
        } else if (dt > GAP_MS) {
            db.event("trou_gps", "Pas de position pendant ${dt / 60_000} min (${"%.1f".format(d / 1000f)} km ajoutés en ligne droite)", prev.time)
        }
        db.addToTrip(tripId, pendingMeters / 1000.0, l.time)
        db.addPoint(tripId, l)
        pendingMeters = 0f
        lastMoveAt = now
        Bubble.refresh()
    }

    @Deprecated("Requis sur les anciennes versions d'Android")
    override fun onStatusChanged(provider: String?, status: Int, extras: android.os.Bundle?) {}
    override fun onProviderEnabled(provider: String) { Db.get(this).event("gps", "GPS réactivé") }
    override fun onProviderDisabled(provider: String) {
        Db.get(this).event("gps", "GPS désactivé")
        alert("GPS désactivé", "Les km ne sont plus comptés. Réactive la localisation.")
    }

    private fun closeTrip() {
        if (tripId >= 0) Db.get(this).closeTrip(tripId)
        tripId = -1
        pendingMeters = 0f
    }

    private fun stopTracking() {
        closeTrip()
        handler.removeCallbacks(tick)
        handler.removeCallbacks(btStop)
        try { lm?.removeUpdates(this) } catch (_: Exception) {}
        listening = false
        lastLoc = null
        Prefs.setTracking(this, false)
        Prefs.setMode(this, "auto")
        Bubble.setService(this, false)
        stopForeground(STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    override fun onTaskRemoved(rootIntent: Intent?) {
        super.onTaskRemoved(rootIntent)
        if (Prefs.tracking(this)) {
            Db.get(this).event("appli", "Appli fermée depuis les récentes, suivi maintenu")
            Bubble.taskRemoved(this)
        }
    }

    override fun onDestroy() {
        Bubble.setService(this, false)
        handler.removeCallbacks(tick)
        try { lm?.removeUpdates(this) } catch (_: Exception) {}
        super.onDestroy()
    }

    // ---------- Notifications ----------

    private fun kmToday(): Double = Db.get(this).kmByMode(startOfToday()).values.sum()

    private fun buildNotification(): Notification {
        val mode = Prefs.mode(this)
        val open = PendingIntent.getActivity(
            this, 0, Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )
        fun action(code: Int, m: String): Notification.Action {
            val label = (if (m == mode) "● " else "") + Prefs.modeLabel(m)
            val pi = PendingIntent.getService(
                this, code,
                Intent(this, TrackingService::class.java).setAction(ACTION_MODE).putExtra(EXTRA_MODE, m),
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
            )
            return Notification.Action.Builder(Icon.createWithResource(this, R.drawable.ic_stat), label, pi).build()
        }
        val b = Notification.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat)
            .setContentTitle("Tracker · suivi actif")
            .setContentText("Mode ${Prefs.modeLabel(mode)} · ${"%.1f".format(kmToday())} km aujourd'hui")
            .setOngoing(true)
            .setContentIntent(open)
            .addAction(action(10, "auto"))
            .addAction(action(11, "asg"))
            .addAction(action(12, "per"))
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            b.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE)
        }
        return b.build()
    }

    private fun updateNotification() {
        if (!Prefs.tracking(this)) return
        getSystemService(NotificationManager::class.java).notify(NID, buildNotification())
    }

    private fun alert(title: String, text: String) {
        val open = PendingIntent.getActivity(
            this, 1, Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )
        val n = Notification.Builder(this, CHANNEL_ALERT)
            .setSmallIcon(R.drawable.ic_stat).setContentTitle(title).setContentText(text)
            .setContentIntent(open).setAutoCancel(true).build()
        getSystemService(NotificationManager::class.java).notify(2, n)
    }
}

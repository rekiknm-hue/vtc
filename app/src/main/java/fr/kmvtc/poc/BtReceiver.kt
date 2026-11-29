package fr.kmvtc.poc

import android.app.Notification
import android.app.NotificationManager
import android.app.PendingIntent
import android.bluetooth.BluetoothDevice
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build

/**
 * Démarre le suivi quand le téléphone se connecte au Bluetooth de la voiture,
 * et programme l'arrêt 5 min après la déconnexion.
 */
class BtReceiver : BroadcastReceiver() {

    override fun onReceive(ctx: Context, intent: Intent) {
        val device: BluetoothDevice? = if (Build.VERSION.SDK_INT >= 33) {
            intent.getParcelableExtra(BluetoothDevice.EXTRA_DEVICE, BluetoothDevice::class.java)
        } else {
            @Suppress("DEPRECATION") intent.getParcelableExtra(BluetoothDevice.EXTRA_DEVICE)
        }
        val car = Prefs.carAddress(ctx) ?: return
        val address = try { device?.address } catch (_: SecurityException) { null } ?: return
        if (address != car) return
        val db = Db.get(ctx)

        when (intent.action) {
            BluetoothDevice.ACTION_ACL_CONNECTED -> {
                if (Prefs.tracking(ctx)) {
                    try { TrackingService.send(ctx, TrackingService.ACTION_BT_ON) } catch (_: Exception) {}
                    return
                }
                try {
                    TrackingService.start(ctx, "Auris")
                    db.event("auto", "Démarrage automatique (Bluetooth voiture)")
                } catch (e: Exception) {
                    // Android peut refuser un démarrage en arrière-plan : on demande un toucher.
                    db.event("auto_refuse", "Démarrage auto refusé par Android : ${e.javaClass.simpleName}")
                    TrackingService.ensureChannels(ctx)
                    val pi = PendingIntent.getActivity(
                        ctx, 3,
                        Intent(ctx, MainActivity::class.java).putExtra(MainActivity.EXTRA_AUTOSTART, true),
                        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
                    )
                    val n = Notification.Builder(ctx, TrackingService.CHANNEL_ALERT)
                        .setSmallIcon(R.drawable.ic_stat)
                        .setContentTitle("Voiture connectée")
                        .setContentText("Touchez pour démarrer le suivi des km")
                        .setContentIntent(pi).setAutoCancel(true).build()
                    try { ctx.getSystemService(NotificationManager::class.java).notify(4, n) } catch (_: SecurityException) {}
                }
            }
            BluetoothDevice.ACTION_ACL_DISCONNECTED -> {
                if (!Prefs.tracking(ctx)) return
                try {
                    TrackingService.send(ctx, TrackingService.ACTION_BT_OFF)
                } catch (e: Exception) {
                    db.event("erreur", "Arrêt auto impossible : ${e.javaClass.simpleName}")
                }
            }
        }
    }
}

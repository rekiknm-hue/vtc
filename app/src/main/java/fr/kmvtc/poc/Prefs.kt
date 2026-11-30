package fr.kmvtc.poc

import android.content.Context
import android.content.SharedPreferences

/** Réglages et état du suivi, gardés sur le téléphone. */
object Prefs {
    private fun p(c: Context): SharedPreferences =
        c.getSharedPreferences("kmvtc", Context.MODE_PRIVATE)

    /** Mode en cours : "auto", "asg" (assistance) ou "per" (perso). */
    fun mode(c: Context): String = p(c).getString("mode", "auto") ?: "auto"
    fun setMode(c: Context, v: String) = p(c).edit().putString("mode", v).apply()

    fun tracking(c: Context): Boolean = p(c).getBoolean("tracking", false)
    fun setTracking(c: Context, v: Boolean) = p(c).edit().putBoolean("tracking", v).apply()

    fun since(c: Context): Long = p(c).getLong("since", 0L)
    fun setSince(c: Context, v: Long) = p(c).edit().putLong("since", v).apply()

    /** "Auris" ou "Autre" (voiture de remplacement : km exclus des IK). */
    fun vehicle(c: Context): String = p(c).getString("vehicle", "Auris") ?: "Auris"
    fun setVehicle(c: Context, v: String) = p(c).edit().putString("vehicle", v).apply()

    fun carAddress(c: Context): String? = p(c).getString("carAddress", null)
    fun carName(c: Context): String? = p(c).getString("carName", null)
    fun setCar(c: Context, address: String, name: String) =
        p(c).edit().putString("carAddress", address).putString("carName", name).apply()

    /** Dernier signe de vie du service (pour repérer une coupure par Android). */
    fun heartbeat(c: Context): Long = p(c).getLong("heartbeat", 0L)
    fun setHeartbeat(c: Context, v: Long) = p(c).edit().putLong("heartbeat", v).apply()

    /** Heure du dernier point GPS reçu. */
    fun lastFix(c: Context): Long = p(c).getLong("lastFix", 0L)
    fun setLastFix(c: Context, v: Long) = p(c).edit().putLong("lastFix", v).apply()

    /** Bulle flottante activée (par défaut oui) et sa position à l'écran. */
    fun bubble(c: Context): Boolean = p(c).getBoolean("bubble", true)
    fun setBubble(c: Context, v: Boolean) = p(c).edit().putBoolean("bubble", v).apply()
    fun bubbleX(c: Context): Int = p(c).getInt("bubbleX", 0)
    fun bubbleY(c: Context): Int = p(c).getInt("bubbleY", 400)
    fun setBubblePos(c: Context, x: Int, y: Int) = p(c).edit().putInt("bubbleX", x).putInt("bubbleY", y).apply()

    fun modeLabel(m: String): String = when (m) {
        "asg" -> "Assistance"
        "per" -> "Perso"
        "vtc" -> "VTC"
        else -> "Auto (VTC/Perso)"
    }
}

package fr.kmvtc.poc

import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.provider.Settings
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.widget.LinearLayout
import android.widget.TextView
import kotlin.math.abs

/**
 * Bulle flottante affichée par-dessus les autres applis (Uber, Bolt, GPS) pendant le suivi.
 * - Affiche le mode en cours et les km du jour.
 * - Un toucher ouvre le choix du mode ; on peut la déplacer en la faisant glisser.
 * - Cachée quand l'appli Km VTC est à l'écran.
 */
object Bubble {
    private var app: Context? = null
    private var root: LinearLayout? = null
    private var bubble: TextView? = null
    private var menu: LinearLayout? = null
    private var params: WindowManager.LayoutParams? = null
    private var serviceOn = false
    private var appVisible = false

    fun color(mode: String): Int = when (mode) {
        "asg" -> Color.rgb(230, 126, 34)   // orange
        "per" -> Color.rgb(107, 114, 128)  // gris
        else -> Color.rgb(31, 79, 209)     // bleu
    }

    private fun short(mode: String) = when (mode) { "asg" -> "Assist."; "per" -> "Perso"; else -> "Auto" }

    fun canShow(c: Context) = Settings.canDrawOverlays(c) && Prefs.bubble(c)

    /** Appelé par le service au démarrage / à l'arrêt du suivi. */
    fun setService(c: Context, on: Boolean) { app = c.applicationContext; serviceOn = on; sync() }

    /** Appelé par l'écran principal (onResume / onPause). */
    fun setAppVisible(c: Context, v: Boolean) { app = c.applicationContext; appVisible = v; sync() }

    fun sync() {
        val c = app ?: return
        val want = serviceOn && !appVisible && canShow(c) && Prefs.tracking(c)
        if (want && root == null) add(c)
        if (!want && root != null) remove()
        refresh()
    }

    fun refresh() {
        val c = app ?: return
        val b = bubble ?: return
        val mode = Prefs.mode(c)
        val km = Db.get(c).kmByMode(TrackingService.startOfToday()).values.sum()
        b.text = "${short(mode)}\n${"%.0f".format(km)} km"
        val fixAge = System.currentTimeMillis() - Prefs.lastFix(c)
        val ring = if (Prefs.lastFix(c) > 0 && fixAge < 120_000) Color.rgb(22, 163, 74) else Color.rgb(245, 158, 11)
        b.background = GradientDrawable().apply {
            shape = GradientDrawable.OVAL; setColor(color(mode)); setStroke(dp(c, 4), ring)
        }
    }

    @SuppressLint("ClickableViewAccessibility")
    private fun add(c: Context) {
        val wm = c.getSystemService(WindowManager::class.java)
        val size = dp(c, 68)
        val b = TextView(c).apply {
            gravity = Gravity.CENTER; setTextColor(Color.WHITE); textSize = 12f
            setTypeface(typeface, Typeface.BOLD); elevation = dp(c, 6).toFloat()
        }
        val m = LinearLayout(c).apply { orientation = LinearLayout.VERTICAL; visibility = View.GONE }
        val modes = listOf("auto" to "Auto (VTC/Perso)", "asg" to "Assistance", "per" to "Perso")
        for ((code, label) in modes) {
            m.addView(chip(c, label, color(code)) {
                TrackingService.send(c, TrackingService.ACTION_MODE, code)
                m.visibility = View.GONE
                b.postDelayed({ refresh() }, 300)
            })
        }
        m.addView(chip(c, "Ouvrir l'appli", Color.rgb(55, 65, 81)) {
            m.visibility = View.GONE
            c.startActivity(Intent(c, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        })
        val r = LinearLayout(c).apply { orientation = LinearLayout.VERTICAL; gravity = Gravity.START }
        r.addView(b, LinearLayout.LayoutParams(size, size))
        r.addView(m)

        val p = WindowManager.LayoutParams(
            WindowManager.LayoutParams.WRAP_CONTENT, WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE, PixelFormat.TRANSLUCENT
        ).apply { gravity = Gravity.TOP or Gravity.START; x = Prefs.bubbleX(c); y = Prefs.bubbleY(c) }

        // Glisser pour déplacer, toucher pour ouvrir le menu.
        var sx = 0; var sy = 0; var tx = 0f; var ty = 0f; var moved = false
        b.setOnTouchListener { _, e ->
            when (e.action) {
                MotionEvent.ACTION_DOWN -> { sx = p.x; sy = p.y; tx = e.rawX; ty = e.rawY; moved = false; true }
                MotionEvent.ACTION_MOVE -> {
                    val dx = e.rawX - tx; val dy = e.rawY - ty
                    if (abs(dx) > 12 || abs(dy) > 12) moved = true
                    if (moved) { p.x = sx + dx.toInt(); p.y = sy + dy.toInt(); wm.updateViewLayout(r, p) }
                    true
                }
                MotionEvent.ACTION_UP -> {
                    if (moved) Prefs.setBubblePos(c, p.x, p.y)
                    else m.visibility = if (m.visibility == View.VISIBLE) View.GONE else View.VISIBLE
                    true
                }
                else -> false
            }
        }
        try {
            wm.addView(r, p)
            root = r; bubble = b; menu = m; params = p
        } catch (e: Exception) {
            Db.get(c).event("erreur", "Bulle impossible : ${e.javaClass.simpleName}")
        }
    }

    private fun chip(c: Context, label: String, col: Int, onClick: () -> Unit) = TextView(c).apply {
        text = label; setTextColor(Color.WHITE); textSize = 15f; setTypeface(typeface, Typeface.BOLD)
        setPadding(dp(c, 16), dp(c, 10), dp(c, 16), dp(c, 10))
        background = GradientDrawable().apply { cornerRadius = dp(c, 22).toFloat(); setColor(col) }
        elevation = dp(c, 4).toFloat()
        layoutParams = LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT
        ).apply { topMargin = dp(c, 6) }
        setOnClickListener { onClick() }
    }

    private fun remove() {
        val c = app ?: return
        try { c.getSystemService(WindowManager::class.java).removeView(root) } catch (_: Exception) {}
        root = null; bubble = null; menu = null; params = null
    }

    private fun dp(c: Context, v: Int) = (v * c.resources.displayMetrics.density).toInt()
}

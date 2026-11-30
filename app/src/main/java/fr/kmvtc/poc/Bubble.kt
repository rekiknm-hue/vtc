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
 * - Comme la bulle Uber : un toucher ouvre l'appli, on la glisse où on veut (elle se colle au bord),
 *   et on la ferme en la glissant sur la croix en bas de l'écran.
 * - Appui long : menu rapide des modes.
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
    /** Bulle fermée via la croix : cachée jusqu'au prochain démarrage du suivi. */
    private var dismissed = false

    fun color(mode: String): Int = when (mode) {
        "asg" -> Color.rgb(230, 126, 34)   // orange
        "per" -> Color.rgb(107, 114, 128)  // gris
        else -> Color.rgb(31, 79, 209)     // bleu
    }

    private fun short(mode: String) = when (mode) { "asg" -> "Assist."; "per" -> "Perso"; else -> "Auto" }

    fun canShow(c: Context) = Settings.canDrawOverlays(c) && Prefs.bubble(c)

    /** Appelé par le service au démarrage / à l'arrêt du suivi. */
    fun setService(c: Context, on: Boolean) {
        app = c.applicationContext
        if (on && !serviceOn) dismissed = false
        serviceOn = on; sync()
    }

    /** Appelé par l'écran principal (onResume / onPause). */
    fun setAppVisible(c: Context, v: Boolean) { app = c.applicationContext; appVisible = v; sync() }

    fun sync() {
        val c = app ?: return
        val want = serviceOn && !dismissed && !appVisible && canShow(c) && Prefs.tracking(c)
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
        val size = dp(c, 64)
        val b = TextView(c).apply {
            gravity = Gravity.CENTER; setTextColor(Color.WHITE); textSize = 12f
            setTypeface(typeface, Typeface.BOLD); elevation = dp(c, 6).toFloat()
        }
        // Menu rapide des modes (appui long sur la bulle).
        val m = LinearLayout(c).apply { orientation = LinearLayout.VERTICAL; visibility = View.GONE }
        val modes = listOf("auto" to "Auto (VTC/Perso)", "asg" to "Assistance", "per" to "Perso")
        for ((code, label) in modes) {
            m.addView(chip(c, label, color(code)) {
                TrackingService.send(c, TrackingService.ACTION_MODE, code)
                m.visibility = View.GONE
                b.postDelayed({ refresh() }, 300)
            })
        }
        val r = LinearLayout(c).apply { orientation = LinearLayout.VERTICAL; gravity = Gravity.START }
        r.addView(b, LinearLayout.LayoutParams(size, size))
        r.addView(m)

        val p = WindowManager.LayoutParams(
            WindowManager.LayoutParams.WRAP_CONTENT, WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE, PixelFormat.TRANSLUCENT
        ).apply { gravity = Gravity.TOP or Gravity.START; x = Prefs.bubbleX(c); y = Prefs.bubbleY(c) }

        val dm = c.resources.displayMetrics
        val handler = android.os.Handler(android.os.Looper.getMainLooper())
        var sx = 0; var sy = 0; var tx = 0f; var ty = 0f
        var moved = false; var longDone = false
        val longPress = Runnable {
            if (!moved) { longDone = true; m.visibility = if (m.visibility == View.VISIBLE) View.GONE else View.VISIBLE }
        }

        b.setOnTouchListener { _, e ->
            when (e.action) {
                MotionEvent.ACTION_DOWN -> {
                    sx = p.x; sy = p.y; tx = e.rawX; ty = e.rawY; moved = false; longDone = false
                    handler.postDelayed(longPress, 450)
                    true
                }
                MotionEvent.ACTION_MOVE -> {
                    val dx = e.rawX - tx; val dy = e.rawY - ty
                    if (!moved && (abs(dx) > 12 || abs(dy) > 12)) {
                        moved = true; handler.removeCallbacks(longPress)
                        m.visibility = View.GONE
                        showTarget(c, wm)
                    }
                    if (moved) {
                        p.x = sx + dx.toInt(); p.y = sy + dy.toInt()
                        wm.updateViewLayout(r, p)
                        highlightTarget(nearTarget(c, e.rawX, e.rawY))
                    }
                    true
                }
                MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                    handler.removeCallbacks(longPress)
                    if (moved) {
                        val close = nearTarget(c, e.rawX, e.rawY)
                        hideTarget(wm)
                        if (close) {
                            dismissed = true
                            Db.get(c).event("bulle", "Bulle fermée (revient au prochain démarrage du suivi)")
                            remove()
                        } else {
                            // Comme Uber : la bulle se colle au bord gauche ou droit.
                            p.x = if (p.x + size / 2 < dm.widthPixels / 2) 0 else dm.widthPixels - size
                            wm.updateViewLayout(r, p)
                            Prefs.setBubblePos(c, p.x, p.y)
                        }
                    } else if (!longDone && e.action == MotionEvent.ACTION_UP) {
                        // Toucher simple : ouvre l'appli.
                        m.visibility = View.GONE
                        c.startActivity(Intent(c, MainActivity::class.java)
                            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP))
                    }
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

    // ---------- Croix de fermeture en bas de l'écran ----------
    private var target: TextView? = null

    private fun targetCenter(c: Context): Pair<Float, Float> {
        val dm = c.resources.displayMetrics
        return dm.widthPixels / 2f to (dm.heightPixels - dp(c, 110)).toFloat()
    }

    private fun nearTarget(c: Context, x: Float, y: Float): Boolean {
        val (cx, cy) = targetCenter(c)
        val dx = x - cx; val dy = y - cy
        return dx * dx + dy * dy < (dp(c, 80) * dp(c, 80)).toFloat()
    }

    private fun showTarget(c: Context, wm: WindowManager) {
        if (target != null) return
        val s = dp(c, 64)
        val t = TextView(c).apply {
            text = "✕"; textSize = 26f; gravity = Gravity.CENTER; setTextColor(Color.WHITE)
            background = GradientDrawable().apply {
                shape = GradientDrawable.OVAL; setColor(Color.argb(200, 30, 30, 30)); setStroke(dp(c, 2), Color.WHITE)
            }
        }
        val (cx, cy) = targetCenter(c)
        val lp = WindowManager.LayoutParams(
            s, s, WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE,
            PixelFormat.TRANSLUCENT
        ).apply { gravity = Gravity.TOP or Gravity.START; x = (cx - s / 2).toInt(); y = (cy - s / 2).toInt() }
        try { wm.addView(t, lp); target = t } catch (_: Exception) {}
    }

    private fun highlightTarget(on: Boolean) {
        val t = target ?: return
        val k = if (on) 1.3f else 1f
        t.scaleX = k; t.scaleY = k
    }

    private fun hideTarget(wm: WindowManager) {
        val t = target ?: return
        try { wm.removeView(t) } catch (_: Exception) {}
        target = null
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

package fr.kmvtc.poc

import android.animation.ValueAnimator
import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.view.Gravity
import android.view.HapticFeedbackConstants
import android.view.MotionEvent
import android.view.VelocityTracker
import android.view.View
import android.view.WindowManager
import android.view.animation.DecelerateInterpolator
import android.view.animation.OvershootInterpolator
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import kotlin.math.abs
import kotlin.math.hypot

/**
 * Bulle flottante façon Uber, affichée par-dessus les autres applis pendant le suivi.
 * - Toucher : ouvre l'appli.
 * - Glisser : la bulle suit le doigt ; lâchée, elle glisse en douceur vers le bord le plus proche
 *   (ou vers le côté où on l'a lancée).
 * - Pendant le glissement, une croix discrète apparaît en bas ; près d'elle la bulle est aimantée,
 *   lâchée dessus elle se ferme (elle revient au prochain démarrage du suivi).
 * - Appui long : menu rapide des modes.
 * Cachée quand l'appli Tracker est à l'écran.
 */
object Bubble {
    private var app: Context? = null
    private var serviceOn = false
    private var appVisible = false
    private var dismissed = false

    // Fenêtre de la bulle
    private var win: FrameLayout? = null
    private var bp: WindowManager.LayoutParams? = null
    private var circle: FrameLayout? = null
    private var badge: TextView? = null
    private var dot: View? = null
    private var anim: ValueAnimator? = null

    // Croix de fermeture
    private var closeWin: FrameLayout? = null
    private var closeCircle: FrameLayout? = null

    // Menu des modes
    private var menuWin: LinearLayout? = null

    private val main = Handler(Looper.getMainLooper())

    fun color(mode: String): Int = when (mode) {
        "asg" -> Color.rgb(234, 88, 12)    // orange
        "per" -> Color.rgb(75, 85, 99)     // gris
        else -> Color.rgb(31, 79, 209)     // bleu
    }

    fun canShow(c: Context) = Settings.canDrawOverlays(c) && Prefs.bubble(c)

    fun setService(c: Context, on: Boolean) {
        app = c.applicationContext
        if (on && !serviceOn) dismissed = false
        serviceOn = on; sync()
    }

    /** Appli fermée depuis l'écran des applis récentes : la bulle doit rester, on la remet. */
    fun taskRemoved(c: Context) {
        app = c.applicationContext; appVisible = false
        main.postDelayed({ remove(animated = false); sync() }, 400)
    }

    fun setAppVisible(c: Context, v: Boolean) { app = c.applicationContext; appVisible = v; sync() }

    fun sync() {
        val c = app ?: return
        val want = serviceOn && !dismissed && !appVisible && canShow(c) && Prefs.tracking(c)
        // La fenêtre a pu être retirée par Android (appli fermée depuis les récentes) : on la recrée.
        val w = win
        if (w != null && !w.isAttachedToWindow) { win = null; bp = null; circle = null; badge = null; dot = null }
        if (want && win == null) add(c)
        if (!want && win != null) remove(animated = false)
        refresh()
    }

    fun refresh() {
        val c = app ?: return
        val circ = circle ?: return
        val mode = Prefs.mode(c)
        circ.background = GradientDrawable().apply {
            shape = GradientDrawable.OVAL; setColor(color(mode)); setStroke(dp(c, 2), Color.WHITE)
        }
        val km = Db.get(c).kmByMode(TrackingService.startOfToday()).values.sum()
        badge?.text = "%.0f km".format(km)
        val fixAge = System.currentTimeMillis() - Prefs.lastFix(c)
        val ok = Prefs.lastFix(c) > 0 && fixAge < 120_000
        (dot?.background as? GradientDrawable)?.setColor(if (ok) Color.rgb(34, 197, 94) else Color.rgb(245, 158, 11))
    }

    // ---------------- Construction ----------------

    private fun wm(c: Context) = c.getSystemService(WindowManager::class.java)

    private fun screen(c: Context): Pair<Int, Int> {
        return if (Build.VERSION.SDK_INT >= 30) {
            val b = wm(c).currentWindowMetrics.bounds; b.width() to b.height()
        } else {
            @Suppress("DEPRECATION") val dm = android.util.DisplayMetrics().also { wm(c).defaultDisplay.getRealMetrics(it) }
            dm.widthPixels to dm.heightPixels
        }
    }

    private fun overlayParams(w: Int, h: Int, touchable: Boolean) = WindowManager.LayoutParams(
        w, h, WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
        WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
            WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or
            WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS or
            (if (touchable) 0 else WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE),
        PixelFormat.TRANSLUCENT
    ).apply { gravity = Gravity.TOP or Gravity.START }

    private fun size(c: Context) = dp(c, 58)      // diamètre de la bulle
    private fun pad(c: Context) = dp(c, 12)       // marge pour l'ombre et le badge
    private fun winSize(c: Context) = size(c) + 2 * pad(c)

    @SuppressLint("ClickableViewAccessibility")
    private fun add(c: Context) {
        val s = size(c); val pd = pad(c); val ws = winSize(c)

        val circ = FrameLayout(c).apply { elevation = dp(c, 8).toFloat() }
        circ.addView(ImageView(c).apply { setImageResource(R.drawable.ic_stat) },
            FrameLayout.LayoutParams(dp(c, 28), dp(c, 28), Gravity.CENTER))
        val d = View(c).apply {
            background = GradientDrawable().apply { shape = GradientDrawable.OVAL; setStroke(dp(c, 2), Color.WHITE) }
            elevation = dp(c, 9).toFloat()
        }
        val bdg = TextView(c).apply {
            textSize = 10f; setTextColor(Color.rgb(17, 24, 39)); setTypeface(typeface, Typeface.BOLD)
            setPadding(dp(c, 6), dp(c, 1), dp(c, 6), dp(c, 1))
            background = GradientDrawable().apply { cornerRadius = dp(c, 10).toFloat(); setColor(Color.WHITE) }
            elevation = dp(c, 9).toFloat()
        }
        val root = FrameLayout(c).apply { clipChildren = false; clipToPadding = false }
        root.addView(circ, FrameLayout.LayoutParams(s, s).apply { leftMargin = pd; topMargin = pd })
        root.addView(d, FrameLayout.LayoutParams(dp(c, 14), dp(c, 14)).apply { leftMargin = pd + s - dp(c, 13); topMargin = pd })
        root.addView(bdg, FrameLayout.LayoutParams(FrameLayout.LayoutParams.WRAP_CONTENT, FrameLayout.LayoutParams.WRAP_CONTENT,
            Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL).apply { bottomMargin = dp(c, 2) })

        val (sw, sh) = screen(c)
        val p = overlayParams(ws, ws, true).apply {
            val savedX = Prefs.bubbleX(c)
            x = if (savedX <= 0) edgeX(c, left = true) else edgeX(c, left = false)
            y = Prefs.bubbleY(c).coerceIn(dp(c, 40), sh - ws - dp(c, 80))
        }

        var tx = 0f; var ty = 0f; var sx = 0; var sy = 0
        var dragging = false; var longDone = false; var magnet = false
        var vt: VelocityTracker? = null
        val slop = dp(c, 8)
        val longPress = Runnable {
            if (!dragging) {
                longDone = true
                root.performHapticFeedback(HapticFeedbackConstants.LONG_PRESS)
                pressed(circ, false)
                showMenu(c)
            }
        }

        root.setOnTouchListener { _, e ->
            when (e.actionMasked) {
                MotionEvent.ACTION_DOWN -> {
                    anim?.cancel(); hideMenu()
                    tx = e.rawX; ty = e.rawY; sx = p.x; sy = p.y
                    dragging = false; longDone = false; magnet = false
                    vt?.recycle(); vt = VelocityTracker.obtain().also { it.addMovement(e) }
                    pressed(circ, true)
                    main.postDelayed(longPress, 450)
                    true
                }
                MotionEvent.ACTION_MOVE -> {
                    vt?.addMovement(e)
                    val dx = e.rawX - tx; val dy = e.rawY - ty
                    if (!dragging && hypot(dx, dy) > slop && !longDone) {
                        dragging = true; main.removeCallbacks(longPress); pressed(circ, false)
                        showClose(c)
                    }
                    if (dragging) {
                        val (cx, cy) = closeCenter(c)
                        val near = hypot(e.rawX - cx, e.rawY - cy) < dp(c, 90)
                        if (near && !magnet) {
                            magnet = true
                            root.performHapticFeedback(HapticFeedbackConstants.VIRTUAL_KEY)
                            closeCircle?.animate()?.scaleX(1.25f)?.scaleY(1.25f)?.setDuration(150)?.start()
                            animateTo(c, (cx - ws / 2f).toInt(), (cy - ws / 2f).toInt(), 140, DecelerateInterpolator())
                        } else if (!near && magnet) {
                            magnet = false
                            closeCircle?.animate()?.scaleX(1f)?.scaleY(1f)?.setDuration(150)?.start()
                        }
                        if (!magnet) {
                            anim?.cancel()
                            p.x = sx + dx.toInt(); p.y = sy + dy.toInt()
                            update(c)
                        }
                    }
                    true
                }
                MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                    main.removeCallbacks(longPress)
                    pressed(circ, false)
                    vt?.addMovement(e); vt?.computeCurrentVelocity(1000)
                    val vx = vt?.xVelocity ?: 0f; val vy = vt?.yVelocity ?: 0f
                    vt?.recycle(); vt = null
                    when {
                        dragging && magnet -> close(c)
                        dragging -> { hideClose(); snap(c, vx, vy) }
                        !longDone && e.actionMasked == MotionEvent.ACTION_UP -> openApp(c)
                    }
                    true
                }
                else -> false
            }
        }

        try {
            wm(c).addView(root, p)
            win = root; bp = p; circle = circ; badge = bdg; dot = d
            // Entrée en douceur
            circ.scaleX = 0f; circ.scaleY = 0f
            circ.animate().scaleX(1f).scaleY(1f).setDuration(320).setInterpolator(OvershootInterpolator(1.6f)).start()
        } catch (ex: Exception) {
            Db.get(c).event("erreur", "Bulle impossible : ${ex.javaClass.simpleName}")
        }
    }

    // ---------------- Mouvements ----------------

    private fun edgeX(c: Context, left: Boolean): Int {
        val (sw, _) = screen(c)
        val m = dp(c, 2)
        return if (left) -pad(c) + m else sw - winSize(c) + pad(c) - m
    }

    private fun update(c: Context) {
        val w = win ?: return; val p = bp ?: return
        try { wm(c).updateViewLayout(w, p) } catch (_: Exception) {}
    }

    private fun animateTo(c: Context, x: Int, y: Int, ms: Long, interp: android.animation.TimeInterpolator) {
        val p = bp ?: return
        anim?.cancel()
        val x0 = p.x; val y0 = p.y
        anim = ValueAnimator.ofFloat(0f, 1f).apply {
            duration = ms; interpolator = interp
            addUpdateListener { a ->
                val f = a.animatedValue as Float
                p.x = (x0 + (x - x0) * f).toInt(); p.y = (y0 + (y - y0) * f).toInt()
                update(c)
            }
            start()
        }
    }

    /** Glisse vers le bord : celui vers lequel on a lancé la bulle, sinon le plus proche. */
    private fun snap(c: Context, vx: Float, vy: Float) {
        val p = bp ?: return
        val (sw, sh) = screen(c); val ws = winSize(c)
        val left = when {
            abs(vx) > dp(c, 600) -> vx < 0
            else -> p.x + ws / 2 < sw / 2
        }
        val targetY = (p.y + (vy * 0.12f).toInt()).coerceIn(dp(c, 40), sh - ws - dp(c, 80))
        val dist = abs(edgeX(c, left) - p.x)
        val ms = (220 + dist / 4).coerceAtMost(420).toLong()
        animateTo(c, edgeX(c, left), targetY, ms, OvershootInterpolator(0.9f))
        Prefs.setBubblePos(c, if (left) 0 else 1, targetY)
    }

    private fun pressed(v: View, on: Boolean) {
        val k = if (on) 0.9f else 1f
        v.animate().scaleX(k).scaleY(k).setDuration(110).start()
    }

    private fun openApp(c: Context) {
        c.startActivity(Intent(c, MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP))
    }

    private fun close(c: Context) {
        dismissed = true
        Db.get(c).event("bulle", "Bulle fermée (revient au prochain démarrage du suivi)")
        closeCircle?.animate()?.scaleX(1f)?.scaleY(1f)?.setDuration(150)?.start()
        circle?.animate()?.scaleX(0f)?.scaleY(0f)?.alpha(0f)?.setDuration(180)
            ?.withEndAction { remove(animated = false); hideClose() }?.start()
    }

    // ---------------- Croix de fermeture ----------------

    private fun closeCenter(c: Context): Pair<Float, Float> {
        val (sw, sh) = screen(c)
        return sw / 2f to (sh - dp(c, 110)).toFloat()
    }

    private fun showClose(c: Context) {
        if (closeWin != null) return
        val (sw, sh) = screen(c)
        val h = dp(c, 220)
        val root = FrameLayout(c).apply {
            // Léger dégradé sombre en bas, comme les bulles Uber / Messenger
            background = GradientDrawable(GradientDrawable.Orientation.BOTTOM_TOP,
                intArrayOf(Color.argb(110, 0, 0, 0), Color.argb(0, 0, 0, 0)))
            alpha = 0f
        }
        val cs = dp(c, 48)
        val circ = FrameLayout(c).apply {
            background = GradientDrawable().apply {
                shape = GradientDrawable.OVAL; setColor(Color.argb(150, 20, 20, 20))
                setStroke(dp(c, 1), Color.argb(200, 255, 255, 255))
            }
        }
        circ.addView(ImageView(c).apply { setImageResource(R.drawable.ic_close) },
            FrameLayout.LayoutParams(dp(c, 20), dp(c, 20), Gravity.CENTER))
        val (_, cy) = closeCenter(c)
        root.addView(circ, FrameLayout.LayoutParams(cs, cs).apply {
            leftMargin = sw / 2 - cs / 2
            topMargin = (cy - (sh - h)).toInt() - cs / 2
        })
        val p = overlayParams(sw, h, false).apply { x = 0; y = sh - h }
        try {
            wm(c).addView(root, p)
            closeWin = root; closeCircle = circ
            circ.translationY = dp(c, 40).toFloat()
            root.animate().alpha(1f).setDuration(180).start()
            circ.animate().translationY(0f).setDuration(220).setInterpolator(DecelerateInterpolator()).start()
        } catch (_: Exception) {}
    }

    private fun hideClose() {
        val c = app ?: return
        val w = closeWin ?: return
        closeWin = null; closeCircle = null
        w.animate().alpha(0f).setDuration(160).withEndAction {
            try { wm(c).removeView(w) } catch (_: Exception) {}
        }.start()
    }

    // ---------------- Menu rapide des modes (appui long) ----------------

    @SuppressLint("ClickableViewAccessibility")
    private fun showMenu(c: Context) {
        if (menuWin != null) return
        val p0 = bp ?: return
        val (sw, _) = screen(c)
        val current = Prefs.mode(c)
        val card = LinearLayout(c).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(c, 6), dp(c, 6), dp(c, 6), dp(c, 6))
            background = GradientDrawable().apply { cornerRadius = dp(c, 18).toFloat(); setColor(Color.WHITE) }
            elevation = dp(c, 10).toFloat()
        }
        card.addView(TextView(c).apply {
            text = "Mode du trajet"; textSize = 12f; setTextColor(Color.rgb(107, 114, 128))
            setPadding(dp(c, 12), dp(c, 6), dp(c, 12), dp(c, 4))
        })
        for ((code, label) in listOf("auto" to "Auto (VTC/Perso)", "asg" to "Assistance", "per" to "Perso")) {
            val row = LinearLayout(c).apply {
                orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL
                setPadding(dp(c, 12), dp(c, 10), dp(c, 16), dp(c, 10))
                if (code == current) background = GradientDrawable().apply {
                    cornerRadius = dp(c, 12).toFloat(); setColor(Color.argb(28, Color.red(color(code)), Color.green(color(code)), Color.blue(color(code))))
                }
                setOnClickListener {
                    performHapticFeedback(HapticFeedbackConstants.VIRTUAL_KEY)
                    TrackingService.send(c, TrackingService.ACTION_MODE, code)
                    hideMenu()
                    main.postDelayed({ refresh() }, 300)
                }
            }
            row.addView(View(c).apply {
                background = GradientDrawable().apply { shape = GradientDrawable.OVAL; setColor(color(code)) }
            }, LinearLayout.LayoutParams(dp(c, 12), dp(c, 12)).apply { rightMargin = dp(c, 12) })
            row.addView(TextView(c).apply {
                text = label + if (code == current) "   ✓" else ""
                textSize = 16f; setTextColor(Color.rgb(17, 24, 39))
                if (code == current) setTypeface(typeface, Typeface.BOLD)
            })
            card.addView(row)
        }
        val wrap = LinearLayout(c).apply { setPadding(dp(c, 12), dp(c, 12), dp(c, 12), dp(c, 12)); addView(card) }
        val left = p0.x + winSize(c) / 2 < sw / 2
        val p = overlayParams(WindowManager.LayoutParams.WRAP_CONTENT, WindowManager.LayoutParams.WRAP_CONTENT, true).apply {
            flags = flags or WindowManager.LayoutParams.FLAG_WATCH_OUTSIDE_TOUCH
            y = p0.y
            if (left) { gravity = Gravity.TOP or Gravity.START; x = p0.x + winSize(c) - dp(c, 8) }
            else { gravity = Gravity.TOP or Gravity.END; x = sw - p0.x - dp(c, 8) }
        }
        wrap.setOnTouchListener { _, e -> if (e.actionMasked == MotionEvent.ACTION_OUTSIDE) { hideMenu(); true } else false }
        try {
            wm(c).addView(wrap, p); menuWin = wrap
            card.alpha = 0f; card.scaleX = 0.92f; card.scaleY = 0.92f
            card.pivotX = if (left) 0f else dp(c, 220).toFloat(); card.pivotY = 0f
            card.animate().alpha(1f).scaleX(1f).scaleY(1f).setDuration(160).setInterpolator(DecelerateInterpolator()).start()
        } catch (_: Exception) {}
    }

    private fun hideMenu() {
        val c = app ?: return
        val w = menuWin ?: return
        menuWin = null
        try { wm(c).removeView(w) } catch (_: Exception) {}
    }

    private fun remove(animated: Boolean) {
        val c = app ?: return
        anim?.cancel(); hideMenu()
        val w = win ?: return
        win = null; bp = null; circle = null; badge = null; dot = null
        try { wm(c).removeView(w) } catch (_: Exception) {}
    }

    private fun dp(c: Context, v: Int) = (v * c.resources.displayMetrics.density).toInt()
}

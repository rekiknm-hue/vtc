package fr.kmvtc.poc

import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import android.location.Location

data class Trip(
    val id: Long, val start: Long, val end: Long, val km: Double,
    val mode: String, val origMode: String, val vehicle: String, val closed: Boolean
)

data class Ev(val t: Long, val type: String, val detail: String)

/**
 * Base de données locale.
 * - trips : un trajet = un déplacement continu, avec son mode et ses km.
 * - points : les positions GPS de chaque trajet (la preuve).
 * - events : coupures, trous GPS, démarrages et arrêts.
 * Un changement de mode garde le mode d'origine (colonne orig_mode).
 */
class Db private constructor(ctx: Context) : SQLiteOpenHelper(ctx, "km.db", null, 1) {

    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL(
            "CREATE TABLE trips(id INTEGER PRIMARY KEY AUTOINCREMENT, start INTEGER, t_end INTEGER, " +
                "km REAL, mode TEXT, orig_mode TEXT, vehicle TEXT, closed INTEGER)"
        )
        db.execSQL(
            "CREATE TABLE points(id INTEGER PRIMARY KEY AUTOINCREMENT, trip_id INTEGER, t INTEGER, " +
                "lat REAL, lon REAL, acc REAL, speed REAL)"
        )
        db.execSQL("CREATE TABLE events(id INTEGER PRIMARY KEY AUTOINCREMENT, t INTEGER, type TEXT, detail TEXT)")
    }

    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) {}

    fun openTrip(start: Long, mode: String, vehicle: String): Long {
        val v = ContentValues().apply {
            put("start", start); put("t_end", start); put("km", 0.0)
            put("mode", mode); put("orig_mode", mode); put("vehicle", vehicle); put("closed", 0)
        }
        return writableDatabase.insert("trips", null, v)
    }

    fun addToTrip(id: Long, km: Double, end: Long) {
        writableDatabase.execSQL("UPDATE trips SET km = km + ?, t_end = ? WHERE id = ?", arrayOf<Any>(km, end, id))
    }

    fun closeTrip(id: Long) {
        writableDatabase.execSQL("UPDATE trips SET closed = 1 WHERE id = ?", arrayOf<Any>(id))
        // Un trajet de moins de 300 m est du bruit GPS : on le supprime.
        writableDatabase.execSQL("DELETE FROM trips WHERE id = ? AND km < 0.3", arrayOf<Any>(id))
    }

    fun setTripMode(id: Long, mode: String) {
        writableDatabase.execSQL("UPDATE trips SET mode = ? WHERE id = ?", arrayOf<Any>(mode, id))
    }

    fun addPoint(tripId: Long, l: Location) {
        val v = ContentValues().apply {
            put("trip_id", tripId); put("t", l.time); put("lat", l.latitude); put("lon", l.longitude)
            put("acc", l.accuracy.toDouble()); put("speed", l.speed.toDouble())
        }
        writableDatabase.insert("points", null, v)
    }

    fun event(type: String, detail: String, t: Long = System.currentTimeMillis()) {
        val v = ContentValues().apply { put("t", t); put("type", type); put("detail", detail) }
        writableDatabase.insert("events", null, v)
    }

    fun tripsSince(t: Long): List<Trip> {
        val out = ArrayList<Trip>()
        readableDatabase.rawQuery(
            "SELECT id,start,t_end,km,mode,orig_mode,vehicle,closed FROM trips WHERE t_end >= ? ORDER BY start DESC",
            arrayOf(t.toString())
        ).use { c ->
            while (c.moveToNext()) out.add(
                Trip(c.getLong(0), c.getLong(1), c.getLong(2), c.getDouble(3), c.getString(4),
                    c.getString(5), c.getString(6), c.getInt(7) == 1)
            )
        }
        return out
    }

    fun eventsSince(t: Long): List<Ev> {
        val out = ArrayList<Ev>()
        readableDatabase.rawQuery("SELECT t,type,detail FROM events WHERE t >= ? ORDER BY t DESC LIMIT 50", arrayOf(t.toString()))
            .use { c -> while (c.moveToNext()) out.add(Ev(c.getLong(0), c.getString(1), c.getString(2))) }
        return out
    }

    /** Km par mode depuis l'instant t. */
    fun kmByMode(t: Long): Map<String, Double> {
        val out = HashMap<String, Double>()
        readableDatabase.rawQuery("SELECT mode, SUM(km) FROM trips WHERE t_end >= ? GROUP BY mode", arrayOf(t.toString()))
            .use { c -> while (c.moveToNext()) out[c.getString(0)] = c.getDouble(1) }
        return out
    }

    fun allTrips(): List<Trip> = tripsSince(0L)

    companion object {
        @Volatile private var inst: Db? = null
        fun get(ctx: Context): Db = inst ?: synchronized(this) {
            inst ?: Db(ctx.applicationContext).also { inst = it }
        }
    }
}

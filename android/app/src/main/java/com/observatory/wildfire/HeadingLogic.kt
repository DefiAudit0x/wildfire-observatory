package com.observatory.wildfire

/**
 * v2.19.0 — heading math, Android-free (unit tests pin the conventions).
 *
 * The radar went from a decorative sweep to a real instrument: the rose,
 * ticks and blips rotate with the DEVICE heading (heading-up card). Two
 * pieces of pure math live here so both the sensor engine and the tests
 * share one authority:
 *
 *  - angleDeltaDeg: shortest signed rotation a→b on the 0..360 circle;
 *  - smoothAngleDeg: circular exponential smoothing (a plain lerp would
 *    explode when crossing the 359→1 wrap — the classic compass jitter).
 */
object HeadingLogic {

    /** Shortest signed delta b−a in (−180, 180]. e.g. (350, 10) → +20. */
    fun angleDeltaDeg(from: Double, to: Double): Double {
        var d = (to - from) % 360.0
        if (d > 180.0) d -= 360.0
        if (d <= -180.0) d += 360.0
        return d
    }

    /**
     * Fix 21 (NHEAD-1): should a non-forced publish notify? The first real
     * sample after a null previous ALWAYS publishes — treating "no previous"
     * as "previous == current" suppressed every live heading, because the
     * delta of a value against itself is zero. A null current never
     * publishes (nothing to show yet); afterwards the 1° gate applies.
     */
    fun shouldPublishHeading(prevNotified: Double?, current: Double?, minDeltaDeg: Double): Boolean {
        val cur = current ?: return false
        val prev = prevNotified ?: return true
        return Math.abs(angleDeltaDeg(prev, cur)) >= minDeltaDeg
    }

    /**
     * Circular exponential smoothing: prev + α·(shortest delta toward next).
     * α=1 snaps (no smoothing), α=0 freezes. 0.25 @ ~4 Hz ≈ the 0.4 s the
     * web 360-alpha compass family feels like — responsive, not twitchy.
     */
    fun smoothAngleDeg(prev: Double, next: Double, alpha: Double): Double {
        val a = alpha.coerceIn(0.0, 1.0)
        if (prev.isNaN()) return next
        val d = angleDeltaDeg(prev, next)
        val v = prev + a * d
        return (v % 360.0 + 360.0) % 360.0
    }

    /** Horizontal projection of the screen's top edge; vertical has no heading. */
    fun screenHeading(matrix: FloatArray): Double? {
        if (matrix.size != 9) return null
        val east = matrix[1].toDouble()
        val north = matrix[4].toDouble()
        if (!east.isFinite() || !north.isFinite() || Math.hypot(east, north) < 1e-4) return null
        return normalizeDeg(Math.toDegrees(Math.atan2(east, north)))
    }

    /** Normalize any raw azimuth into [0, 360). */
    fun normalizeDeg(raw: Double): Double {
        val v = raw % 360.0
        return if (v < 0) v + 360.0 else v
    }
}

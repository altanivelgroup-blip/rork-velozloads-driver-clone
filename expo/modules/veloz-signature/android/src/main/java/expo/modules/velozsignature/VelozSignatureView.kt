package expo.modules.velozsignature

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.view.MotionEvent
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.views.ExpoView
import expo.modules.kotlin.viewevent.EventDispatcher
import kotlin.math.round

/** Draws on Android's UI thread and exports the same curves as SVG path data. */
class VelozSignatureView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  val onStrokeStarted by EventDispatcher()
  val onStrokeFinished by EventDispatcher()
  val onStrokeCancelled by EventDispatcher()

  private data class Point(val x: Float, val y: Float)
  private val density = resources.displayMetrics.density
  private val ink = Paint(Paint.ANTI_ALIAS_FLAG).apply {
    color = Color.rgb(34, 211, 238)
    style = Paint.Style.STROKE
    strokeWidth = 2.4f
    strokeCap = Paint.Cap.ROUND
    strokeJoin = Paint.Join.ROUND
  }
  private val completed = mutableListOf<Path>()
  private val points = mutableListOf<Point>()
  private val curve = Path()
  private val preview = Path()
  private var pointerId = -1

  init {
    setWillNotDraw(false)
    isClickable = true
  }

  fun setTone(tone: String) {
    ink.color = if (tone == "green") Color.rgb(24, 178, 107) else Color.rgb(66, 221, 230)
    invalidate()
  }

  private fun coordinate(value: Float): Float = round(value * 10f) / 10f
  private fun point(x: Float, y: Float) = Point(
    coordinate((x / density).coerceIn(0f, width / density)),
    coordinate((y / density).coerceIn(0f, height / density))
  )
  private fun midpoint(a: Point, b: Point) = Point((a.x + b.x) / 2, (a.y + b.y) / 2)

  private fun addPoint(p: Point) {
    if (points.lastOrNull() == p) return
    if (points.isEmpty()) {
      curve.reset()
      curve.moveTo(p.x, p.y)
    } else if (points.size >= 2) {
      val last = points.last()
      val mid = midpoint(last, p)
      curve.quadTo(last.x, last.y, mid.x, mid.y)
    }
    points.add(p)
  }

  private fun finish() {
    if (points.isEmpty()) return
    val last = points.last()
    val finalPath = Path(curve)
    finalPath.lineTo(if (points.size == 1) last.x + 0.1f else last.x, last.y)
    completed.add(finalPath)
    val first = points.first()
    val d = StringBuilder("M ${first.x} ${first.y}")
    for (i in 1 until points.size - 1) {
      val p = points[i]
      val mid = midpoint(p, points[i + 1])
      d.append(" Q ${p.x} ${p.y} ${mid.x} ${mid.y}")
    }
    if (points.size == 1) d.append(" l 0.1 0")
    else d.append(" L ${last.x} ${last.y}")
    onStrokeFinished(mapOf("path" to d.toString(), "width" to width / density, "height" to height / density))
    points.clear()
    curve.reset()
    pointerId = -1
  }

  private fun cancelStroke() {
    if (pointerId == -1) return
    pointerId = -1
    points.clear()
    curve.reset()
    onStrokeCancelled(emptyMap<String, Any>())
    parent?.requestDisallowInterceptTouchEvent(false)
    invalidate()
  }

  override fun onTouchEvent(event: MotionEvent): Boolean {
    when (event.actionMasked) {
      MotionEvent.ACTION_DOWN -> {
        if (pointerId != -1) cancelStroke()
        pointerId = event.getPointerId(0)
        parent?.requestDisallowInterceptTouchEvent(true)
        requestUnbufferedDispatch(event)
        addPoint(point(event.x, event.y))
        onStrokeStarted(emptyMap<String, Any>())
      }
      MotionEvent.ACTION_MOVE -> {
        val index = event.findPointerIndex(pointerId)
        if (index >= 0) {
          for (h in 0 until event.historySize) {
            addPoint(point(event.getHistoricalX(index, h), event.getHistoricalY(index, h)))
          }
          addPoint(point(event.getX(index), event.getY(index)))
        }
      }
      MotionEvent.ACTION_UP, MotionEvent.ACTION_POINTER_UP -> {
        val index = event.actionIndex
        if (event.getPointerId(index) == pointerId) {
          addPoint(point(event.getX(index), event.getY(index)))
          finish()
          parent?.requestDisallowInterceptTouchEvent(false)
          performClick()
        }
      }
      MotionEvent.ACTION_CANCEL -> cancelStroke()
    }
    invalidate()
    return true
  }

  override fun performClick(): Boolean {
    super.performClick()
    return true
  }

  override fun onDraw(canvas: Canvas) {
    super.onDraw(canvas)
    val save = canvas.save()
    canvas.scale(density, density)
    for (path in completed) canvas.drawPath(path, ink)
    if (points.isNotEmpty()) {
      preview.set(curve)
      val last = points.last()
      preview.lineTo(if (points.size == 1) last.x + 0.1f else last.x, last.y)
      canvas.drawPath(preview, ink)
    }
    canvas.restoreToCount(save)
  }

  override fun onDetachedFromWindow() {
    cancelStroke()
    super.onDetachedFromWindow()
  }
}

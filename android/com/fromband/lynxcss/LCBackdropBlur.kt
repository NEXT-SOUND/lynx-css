package com.fromband.lynxcss

import android.content.Context
import android.graphics.Canvas
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.PorterDuff
import android.graphics.PorterDuffXfermode
import android.graphics.Shader
import com.lynx.react.bridge.ReadableArray
import com.lynx.tasm.behavior.LynxContext
import com.lynx.tasm.behavior.LynxProp
import com.lynx.xelement.blur.BlurView
import com.lynx.xelement.blur.LynxUIBlurView

/**
 * `backdrop-filter: blur()`: what lies behind the element, blurred by a radius in points, over Lynx's own backdrop
 * blur, with the straight fade `mask-image: linear-gradient()` gives it.
 */
class LCBackdropBlur(context: LynxContext) : LynxUIBlurView<LCBackdropBlur.FadedBlur>(context) {
  init {
    setEnableAutoBlur(true)
  }

  override fun createBlurView(context: Context) = FadedBlur(context)

  private val faded get() = view as FadedBlur

  @LynxProp(name = "radius")
  fun setRadius(radius: Double) = setBlurRadius("${radius}px")

  /** Which way the fade runs: `down`, `up`, `right` or `left`. */
  @LynxProp(name = "fade-direction")
  fun setFadeDirection(direction: String?) {
    faded.direction = direction ?: "down"
    faded.invalidate()
  }

  /** The fade's stops as `[place, alpha, ...]`. */
  @LynxProp(name = "fade-stops")
  fun setFadeStops(stops: ReadableArray?) {
    faded.stops = stops?.let { list -> List(list.size()) { list.getDouble(it).toFloat() } }
    faded.invalidate()
  }

  class FadedBlur(context: Context) : BlurView(context) {
    var direction = "down"
    var stops: List<Float>? = null
    private val fade = Paint().apply { xfermode = PorterDuffXfermode(PorterDuff.Mode.DST_IN) }

    override fun draw(canvas: Canvas) {
      val stops = stops?.takeIf { it.size >= 4 } ?: return super.draw(canvas)
      val width = width.toFloat()
      val height = height.toFloat()
      val layer = canvas.saveLayer(0f, 0f, width, height, null)
      super.draw(canvas)
      val places = stops.filterIndexed { index, _ -> index % 2 == 0 }.toFloatArray()
      val colors = stops.filterIndexed { index, _ -> index % 2 == 1 }.map { (it * 255).toInt() shl 24 }.toIntArray()
      val (x0, y0, x1, y1) = when (direction) {
        "up" -> listOf(0f, height, 0f, 0f)
        "right" -> listOf(0f, 0f, width, 0f)
        "left" -> listOf(width, 0f, 0f, 0f)
        else -> listOf(0f, 0f, 0f, height)
      }
      fade.shader = LinearGradient(x0, y0, x1, y1, colors, places, Shader.TileMode.CLAMP)
      canvas.drawRect(0f, 0f, width, height, fade)
      canvas.restoreToCount(layer)
    }
  }
}

package com.fromband.lynxcss

import android.content.Context
import android.graphics.Canvas
import com.lynx.tasm.behavior.LynxContext
import com.lynx.tasm.behavior.ui.view.AndroidView
import com.lynx.tasm.behavior.ui.view.UIView

/**
 * A view that draws within its `clip-path`. Lynx on Android cuts only scroll views, images and a few other elements to
 * their clip path, and draws a plain view whole; iOS cuts every view.
 */
class LCClip(context: LynxContext) : UIView(context) {
  private fun clipped(canvas: Canvas, width: Int, height: Int, draw: () -> Unit) {
    val path = mClipPath?.getPath(width, height) ?: return draw()
    val saved = canvas.save()
    canvas.clipPath(path)
    draw()
    canvas.restoreToCount(saved)
  }

  // A view with nothing of its own to draw skips `draw` and draws only what it holds, in `dispatchDraw`.
  override fun onCreateView(context: Context): AndroidView = object : AndroidView(context) {
    override fun draw(canvas: Canvas) = clipped(canvas, width, height) { super.draw(canvas) }
    override fun dispatchDraw(canvas: Canvas) = clipped(canvas, width, height) { super.dispatchDraw(canvas) }
  }
}

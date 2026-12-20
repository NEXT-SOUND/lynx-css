package com.fromband.lynxcss

import android.graphics.BlendMode
import android.graphics.Paint
import android.os.Build
import android.view.View
import com.lynx.tasm.behavior.LynxContext
import com.lynx.tasm.behavior.LynxProp
import com.lynx.tasm.behavior.ui.view.UIView

/**
 * `mix-blend-mode`: the element and what it holds, composited with what lies behind it by a CSS blend mode, through a
 * layer of its own the system blends as it draws it. Android blends layers from API 29; before that the element draws
 * unblended.
 */
class LCBlend(context: LynxContext) : UIView(context) {
  @LynxProp(name = "mode")
  fun setMode(mode: String?) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return
    val blend = mode?.takeIf { it != "normal" }?.let { BlendMode.valueOf(it.uppercase().replace('-', '_')) }
    if (blend == null) view.setLayerType(View.LAYER_TYPE_NONE, null)
    else view.setLayerType(View.LAYER_TYPE_HARDWARE, Paint().apply { blendMode = blend })
  }
}

package com.fromband.lynxcss

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Rect
import android.graphics.RectF
import android.util.LruCache
import com.lynx.jsbridge.LynxMethod
import com.lynx.jsbridge.LynxModule
import com.lynx.react.bridge.Callback
import com.lynx.react.bridge.JavaOnlyArray
import com.lynx.react.bridge.JavaOnlyMap
import com.lynx.react.bridge.ReadableArray
import java.net.URL
import kotlin.concurrent.thread

/** Decoded pictures kept by their address; a canvas reads a few, often the same one again. */
private val pictures = LruCache<String, Bitmap>(32)

/** A canvas's `drawImage` and `getImageData` over pictures from the network, for reading their colours. */
class LCImagePixels(context: Context) : LynxModule(context) {
  /** Decodes the picture at `address` and answers with its size, or with nothing when it cannot be read. */
  @LynxMethod
  fun load(address: String, callback: Callback) {
    pictures.get(address)?.let { return callback.invoke(size(it)) }
    thread {
      val picture = runCatching { URL(address).openStream().use(BitmapFactory::decodeStream) }.getOrNull()
      if (picture == null) return@thread callback.invoke(null)
      pictures.put(address, picture)
      callback.invoke(size(picture))
    }
  }

  /**
   * A `width` by `height` canvas with each draw `[address, sx, sy, sw, sh, dx, dy, dw, dh]` painted in order, as the
   * RGBA bytes of `region` (`[x, y, w, h]`), the same layout `getImageData` gives.
   */
  @LynxMethod
  fun read(width: Double, height: Double, draws: ReadableArray, region: ReadableArray): JavaOnlyArray {
    val w = region.getInt(2)
    val h = region.getInt(3)
    if (w <= 0 || h <= 0) return JavaOnlyArray()
    val bitmap = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
    val canvas = Canvas(bitmap)
    canvas.translate(-region.getDouble(0).toFloat(), -region.getDouble(1).toFloat())
    val paint = Paint(Paint.FILTER_BITMAP_FLAG)
    for (index in 0 until draws.size()) {
      val draw = draws.getArray(index)
      val picture = pictures.get(draw.getString(0)) ?: continue
      val n = { at: Int -> draw.getDouble(at).toFloat() }
      val source = Rect(n(1).toInt(), n(2).toInt(), (n(1) + n(3)).toInt(), (n(2) + n(4)).toInt())
      canvas.drawBitmap(picture, source, RectF(n(5), n(6), n(5) + n(7), n(6) + n(8)), paint)
    }
    // getPixels answers straight colour, as getImageData does.
    val pixels = IntArray(w * h).also { bitmap.getPixels(it, 0, w, 0, 0, w, h) }
    bitmap.recycle()
    return JavaOnlyArray().apply {
      for (pixel in pixels) {
        pushInt(pixel shr 16 and 0xff)
        pushInt(pixel shr 8 and 0xff)
        pushInt(pixel and 0xff)
        pushInt(pixel ushr 24)
      }
    }
  }

  private fun size(picture: Bitmap) = JavaOnlyMap().apply {
    putInt("width", picture.width)
    putInt("height", picture.height)
  }
}

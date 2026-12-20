package com.fromband.lynxcss

import android.text.InputType
import android.widget.EditText
import com.lynx.tasm.behavior.LynxContext
import com.lynx.tasm.behavior.LynxProp
import com.lynx.xelement.input.LynxUIInput
import com.lynx.xelement.input.LynxUITextArea

private val CAPITALS = InputType.TYPE_TEXT_FLAG_CAP_SENTENCES or InputType.TYPE_TEXT_FLAG_CAP_WORDS or InputType.TYPE_TEXT_FLAG_CAP_CHARACTERS

/** HTML's `autocapitalize`, which the web's fields set and Lynx's do not take. */
private fun EditText.autocapitalize(value: String?) {
  val flag = when (value?.lowercase()) {
    "none", "off" -> 0
    "words" -> InputType.TYPE_TEXT_FLAG_CAP_WORDS
    "characters" -> InputType.TYPE_TEXT_FLAG_CAP_CHARACTERS
    else -> InputType.TYPE_TEXT_FLAG_CAP_SENTENCES
  }
  if (inputType and InputType.TYPE_MASK_CLASS == InputType.TYPE_CLASS_TEXT) inputType = (inputType and CAPITALS.inv()) or flag
}

/** A one-line field that takes `autocapitalize`. */
class LCInput(context: LynxContext) : LynxUIInput(context) {
  @LynxProp(name = "autocapitalize")
  fun setAutocapitalize(value: String?) = view.autocapitalize(value)
}

/** A text area that takes `autocapitalize`. */
class LCTextArea(context: LynxContext) : LynxUITextArea(context) {
  @LynxProp(name = "autocapitalize")
  fun setAutocapitalize(value: String?) = view.autocapitalize(value)
}

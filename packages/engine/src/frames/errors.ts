/**
 * Raised when a widget method rejects its arguments or the requested action.
 * The message follows the client's wording so the Lua binding can rethrow it
 * as a Lua error unchanged.
 */
export class WidgetError extends Error {
  override readonly name = "WidgetError";
}

/** Raised by `CreateFrame` for a frame type the frame model does not have. */
export class UnknownFrameTypeError extends WidgetError {}

/**
 * Keeps a hover popup open that a finger opened (#2874). After a touch the
 * browser also sends mouse events of its own, and when one of them "leaves"
 * the control, the popup would close as if a mouse had moved away, a moment
 * after the finger lifts. One of these for each popup.
 */
export function touchOpen() {
	let held = false;
	return {
		/** The popup closes without asking `stays`. */
		end: () => {
			held = false;
		},
		/** Called when a finger opens the popup. */
		hold: () => {
			held = true;
		},
		/**
		 * Whether the popup stays open against this change. Any other close, and
		 * a mouse that opens it, ends the hold.
		 */
		stays: (open: boolean, reason: string): boolean => {
			if (held && !open && reason === "trigger-hover") {
				return true;
			}
			if (!open || reason === "trigger-hover") {
				held = false;
			}
			return false;
		},
	};
}

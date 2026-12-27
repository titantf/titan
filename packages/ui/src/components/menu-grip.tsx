"use client";

import { DrawerGrip } from "./drawer-grip";

/**
 * The handle of a drop menu or a select list on a phone, where it is a drawer
 * like every other (menu-phone.css, #2887). They have no close button to press
 * for it, so a pull presses Escape inside: that closes the one on top and not
 * the window it was opened from.
 */
export function MenuGrip() {
	return (
		<DrawerGrip
			onDismiss={(popup) =>
				popup.dispatchEvent(
					new KeyboardEvent("keydown", {
						bubbles: true,
						cancelable: true,
						key: "Escape",
					})
				)
			}
		/>
	);
}

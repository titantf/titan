"use client";

import { DrawerGrip } from "./drawer-grip";

/**
 * The handle of a drop menu or a select list on a phone, where it is a drawer
 * like every other (menu-phone.css, #2887). They have no close button to press
 * for it, so a pull presses Escape inside: that closes the one on top and not
 * the window it was opened from.
 *
 * `title` says what the drawer is for, as on every other one. It stays under
 * the handle while the rows pass. A screen reader has the menu's own name.
 */
export function MenuGrip({ title }: { title?: string | undefined }) {
	return (
		<>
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
			{title ? (
				<p
					aria-hidden="true"
					className="sticky top-6 z-12 -mx-2 text-balance bg-inherit px-12 pb-2 text-center font-semibold text-[15px] md:hidden"
				>
					{title}
				</p>
			) : null}
		</>
	);
}

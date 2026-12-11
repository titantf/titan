import type { ReactNode } from "react";

/**
 * The bar of the market that stays on screen on a phone: what the current
 * section offers on the left (filters and sort on the grid), and `action` on
 * the right, which is the Sell button, so selling is one tap away wherever
 * the page is scrolled. Hidden from a tablet up, where the header holds the
 * buttons and the filters sit above the grid.
 */
export function PhoneBar({
	children,
	action,
}: {
	children?: ReactNode;
	action: ReactNode;
}) {
	return (
		<div className="sticky top-[env(safe-area-inset-top)] z-10 -mx-4 mb-2 flex items-center gap-2 bg-background px-4 py-2 md:hidden">
			<div className="flex min-w-0 flex-1 items-center gap-2">{children}</div>
			<div className="shrink-0">{action}</div>
		</div>
	);
}

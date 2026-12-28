import type { ReactNode } from "react";

import { MAIN_CONTENT_ID } from "@/components/site/skip-link";

/**
 * The measures the site and the staff console share: `--page-max` is the
 * widest a page gets, `--rail-pad` the rail's gap to the screen edge.
 */
export const SHELL_MEASURES =
	"[--page-max:72rem] [--rail-pad:1rem] min-[1700px]:[--rail-pad:2.5rem]";

/**
 * The page column of both layouts (app/(site) and app/(admin)), so "Full
 * width", "Menu beside the page" and the quiet look (src/site-looks.css)
 * place every page the same way. A page inside marked `data-shell-wide`
 * takes the whole window.
 */
export function ShellColumn({
	children,
	notices,
}: {
	children: ReactNode;
	/** Alerts and notices over the page. */
	notices?: ReactNode;
}) {
	return (
		<div className="shell-column mx-auto flex w-full max-w-(--page-max) flex-1 flex-col has-data-shell-wide:max-w-none">
			{notices}
			<main
				className="flex-1 px-(--page-side) pt-(--page-top) outline-none has-data-page-flush:px-0 has-data-page-flush:pt-0"
				id={MAIN_CONTENT_ID}
				tabIndex={-1}
			>
				{children}
			</main>
		</div>
	);
}

/**
 * Empty, as wide as the rail while there is room for both: it keeps the column
 * centred. It stands on the right (`order-1`) but goes before the page in the
 * HTML: a browser that draws the first half of a page put the column 40px too
 * far right, and moved it back when the rest came in (#1459).
 */
export function RailBalance() {
	return (
		<div aria-hidden="true" className="rail-balance order-1 hidden md:block" />
	);
}

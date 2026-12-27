import type { ReactNode } from "react";

import { SiteRail } from "./site-rail";

/**
 * The site's page frame around the docs: the rail on the left, and the page
 * moved clear of its closed width, as the site's content column is
 * (apps/web/src/app/(site)/layout.tsx). The first Tab stop is a link past the
 * rail and the docs menu, hidden until it has the focus, as on the site.
 */
export function SiteShell({
	children,
	contentId = "nd-page",
}: {
	children: ReactNode;
	/** Where "Skip to content" goes; fumadocs' own page has `nd-page`. */
	contentId?: string;
}) {
	return (
		<>
			<a
				className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-full focus:bg-fd-popover focus:px-4 focus:py-3 focus:font-semibold focus:text-fd-popover-foreground focus:text-sm focus:outline-2 focus:outline-fd-ring"
				href={`#${contentId}`}
			>
				Skip to content
			</a>
			<SiteRail />
			<div className="flex min-w-0 flex-1 flex-col md:ps-[calc(var(--rail-pad)+4rem)]">
				{children}
			</div>
		</>
	);
}

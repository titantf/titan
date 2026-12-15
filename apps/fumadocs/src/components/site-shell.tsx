import type { ReactNode } from "react";

import { SiteRail } from "./site-rail";

/**
 * The site's page frame around the docs: the rail on the left, and the page
 * moved clear of its closed width, as the site's content column is
 * (apps/web/src/app/(site)/layout.tsx).
 */
export function SiteShell({ children }: { children: ReactNode }) {
	return (
		<>
			<SiteRail />
			<div className="flex min-w-0 flex-1 flex-col md:ps-[calc(var(--rail-pad)+4rem)]">
				{children}
			</div>
		</>
	);
}

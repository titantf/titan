import type { ReactNode } from "react";

import { DocsMenu } from "@/components/docs/docs-menu";
import { DocsMenuSheet } from "@/components/docs/docs-menu-sheet";
import { PageContainer } from "@/components/site/page-header";
import { docsMenu } from "@/lib/docs/menu";

/**
 * The docs, inside the site: the site's rail and phone bar stay around them
 * (this layout is under app/(site)), and the docs add their own menu of
 * pages beside the article. Below `lg` the menu does not fit beside the
 * text, so it opens as a drawer from a pill at the top (DocsMenuSheet).
 */
export default function DocsLayout({ children }: { children: ReactNode }) {
	const groups = docsMenu();
	return (
		<PageContainer className="lg:grid lg:grid-cols-[13rem_minmax(0,1fr)] lg:gap-8">
			<aside className="hidden lg:block">
				<DocsMenu
					className="sticky top-6 -mx-2 max-h-[calc(100dvh-3rem)] overflow-y-auto overscroll-contain px-2 pb-4 [scrollbar-width:thin]"
					groups={groups}
				/>
			</aside>
			<div className="min-w-0">
				<DocsMenuSheet groups={groups} />
				{children}
			</div>
		</PageContainer>
	);
}

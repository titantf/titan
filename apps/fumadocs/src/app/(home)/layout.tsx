import { DocsMenuLayout } from "@/components/docs-menu-layout";
import { SiteShell } from "@/components/site-shell";
import { baseOptions } from "@/lib/layout.shared";
import { menu } from "@/lib/menu";

/**
 * The front page sits in the same frame as every docs page: the site rail,
 * then the docs menu, so it reads like the site's Help Center, not a separate
 * site with a top bar of its own.
 */
export default function Layout({ children }: LayoutProps<"/">) {
	return (
		<SiteShell contentId="docs-home">
			<DocsMenuLayout menu={menu} {...baseOptions()}>
				{children}
			</DocsMenuLayout>
		</SiteShell>
	);
}

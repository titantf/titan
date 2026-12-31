import { DocsMenuLayout } from "@/components/docs-menu-layout";
import { SiteShell } from "@/components/site-shell";
import { baseOptions } from "@/lib/layout.shared";
import { menu } from "@/lib/menu";

export default function Layout({ children }: LayoutProps<"/docs">) {
	return (
		<SiteShell>
			<DocsMenuLayout menu={menu} {...baseOptions()}>
				{children}
			</DocsMenuLayout>
		</SiteShell>
	);
}

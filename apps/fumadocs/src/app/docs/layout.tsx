import { DocsLayout } from "fumadocs-ui/layouts/docs";

import { SiteShell } from "@/components/site-shell";
import { baseOptions } from "@/lib/layout.shared";
import { source } from "@/lib/source";

export default function Layout({ children }: LayoutProps<"/docs">) {
	return (
		<SiteShell>
			<DocsLayout tree={source.getPageTree()} {...baseOptions()}>
				{children}
			</DocsLayout>
		</SiteShell>
	);
}

import type { Metadata } from "next";

import { SECTIONS } from "@/components/downloads/catalogue";
import { DownloadCard } from "@/components/downloads/download-card";
import { LauncherPromo } from "@/components/launcher/launcher-promo";
import { PageContainer, PageHeader } from "@/components/site/page-header";

export const metadata: Metadata = { title: "Downloads" };

/**
 * Re-render every 300 s (LAUNCHER_FEED_REVALIDATE_SECONDS, a literal because
 * Next reads it statically), so the launcher promo follows the release feed.
 */
export const revalidate = 300;

export default function DownloadsPage() {
	return (
		<PageContainer className="space-y-6">
			<PageHeader
				description="Content packs, HUDs, branding, sprays and other community content."
				title="Downloads"
			/>
			<LauncherPromo variant="banner" />
			{SECTIONS.map((section) => (
				<section className="space-y-3" key={section.title}>
					<h2 className="text-muted-foreground text-sm font-medium">
						{section.title}
					</h2>
					<div className="grid gap-3 md:grid-cols-2">
						{section.items.map((item) => (
							<DownloadCard item={item} key={item.name} />
						))}
					</div>
				</section>
			))}
		</PageContainer>
	);
}

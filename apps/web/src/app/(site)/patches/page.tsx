import { Button } from "@hype/ui/components/button";
import { Empty, EmptyHeader, EmptyTitle } from "@hype/ui/components/empty";
import { PlusIcon, RssIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { LegendsBanner } from "@/components/legends/legends-banner";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { PatchGrid } from "@/components/social/content-cards";
import type { ListResponse, PatchCard } from "@/components/social/types";
import { apiGet } from "@/lib/api";

export const metadata: Metadata = {
	description: "Every change to the servers and the site.",
	title: "Patch Notes",
};

/** Patch notes before 2.1 were published in the Steam group discussions. */
const OLDER_PATCHES_URL =
	"https://steamcommunity.com/groups/titantf/discussions";

export default async function PatchesPage() {
	const data = await apiGet<ListResponse<PatchCard>>("/api/social/patches");
	return (
		<PageContainer>
			<PageHeader
				actions={
					<>
						<Button
							nativeButton={false}
							render={
								<a
									aria-label="Patch notes before 2.1"
									href={OLDER_PATCHES_URL}
									rel="noopener noreferrer"
									target="_blank"
								/>
							}
							size="sm"
							variant="outline"
						>
							Before 2.1
						</Button>
						<Button
							nativeButton={false}
							render={
								<a aria-label="RSS feed" href="/api/social/rss/patches" />
							}
							size="sm"
							variant="ghost"
						>
							<RssIcon /> RSS
						</Button>
						{data.canEdit ? (
							<Button
								nativeButton={false}
								render={<Link href="/patches/new" />}
								size="sm"
							>
								<PlusIcon /> New patch
							</Button>
						) : null}
					</>
				}
				description="Every change to the servers and the site."
				title="Patch Notes"
			/>
			<div className="mb-8">
				<LegendsBanner />
			</div>
			{data.canEdit && data.drafts.length > 0 ? (
				<section className="mb-8 space-y-3">
					<h2 className="text-muted-foreground text-sm font-medium">Drafts</h2>
					<PatchGrid items={data.drafts} />
				</section>
			) : null}
			<section className="space-y-3">
				{/* Always present (visually hidden for readers) so the cards' h3
				    titles do not skip a level under the page h1. */}
				<h2
					className={
						data.canEdit
							? "text-muted-foreground text-sm font-medium"
							: "sr-only"
					}
				>
					Published
				</h2>
				{data.published.length === 0 ? (
					<Empty className="border border-dashed">
						<EmptyHeader>
							<EmptyTitle>No patch notes published</EmptyTitle>
						</EmptyHeader>
					</Empty>
				) : (
					<PatchGrid items={data.published} />
				)}
			</section>
		</PageContainer>
	);
}

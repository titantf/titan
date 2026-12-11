import type { Metadata } from "next";

import { FeedsPage } from "@/components/admin/feeds/feeds-page";
import { requireAdminRole } from "@/components/admin/require-role";
import { PageContainer, PageHeader } from "@/components/site/page-header";

export const metadata: Metadata = { title: "News feeds" };

/** RSS feeds whose new items a news bot posts to the Activity feed. */
export default async function AdminFeedsPage() {
	await requireAdminRole("admin", "/admin/feeds");
	return (
		<PageContainer className="max-w-6xl">
			<PageHeader
				description="Outside RSS feeds. A news bot posts each new item to the Activity feed, marked News bot."
				title="News feeds"
			/>
			<FeedsPage now={Date.now()} />
		</PageContainer>
	);
}

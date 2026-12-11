import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ModerationPage } from "@/components/moderation/moderation-page";
import { PageContainer, PageHeader } from "@/components/site/page-header";

export const metadata: Metadata = {
	robots: { follow: false, index: false },
	title: "Moderation preview",
};

/**
 * Dev only: the admin moderation console on sample data (no API call), for
 * screenshots and design review. Production answers 404.
 */
export default function ModerationPreviewPage() {
	if (process.env.NODE_ENV === "production") {
		notFound();
	}
	return (
		<PageContainer className="max-w-7xl">
			<PageHeader
				description="Reported forum threads, replies, posts and comments, in one queue."
				title="Moderation"
			/>
			<ModerationPage sample />
		</PageContainer>
	);
}

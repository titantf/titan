import type { Metadata } from "next";

import { requireAdminRole } from "@/components/admin/require-role";
import { SponsorLinesManager } from "@/components/admin/sponsor-lines/manager";
import { PageContainer, PageHeader } from "@/components/site/page-header";

export const metadata: Metadata = { title: "Sponsor lines" };

/**
 * The labelled ad line in the game chat and on the chat page
 * (titantf/titan#99): moderators book, change and remove lines, admins approve
 * them. The API is apps/server/src/routes/admin/sponsor-lines.ts.
 */
export default async function AdminSponsorLinesPage() {
	await requireAdminRole("mod", "/admin/sponsor-lines");
	return (
		<PageContainer className="max-w-3xl space-y-8">
			<PageHeader
				description="One labelled line of a real sponsor, in the game chat and on the chat page. Titan+ members and players under 18 never get it. With no approved line, nothing shows."
				title="Sponsor lines"
			/>
			<SponsorLinesManager />
		</PageContainer>
	);
}

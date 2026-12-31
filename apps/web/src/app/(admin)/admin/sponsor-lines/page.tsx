import type { Metadata } from "next";

import { StaffPage } from "@/components/admin/kit/surface";
import { requireAdminRole } from "@/components/admin/require-role";
import { SponsorLinesManager } from "@/components/admin/sponsor-lines/manager";

export const metadata: Metadata = { title: "Sponsor lines" };

/**
 * The labelled ad line in the game chat and on the chat page
 * (titantf/titan#99): moderators book, change and remove lines, admins approve
 * them. The API is apps/server/src/routes/admin/sponsor-lines.ts.
 */
export default async function AdminSponsorLinesPage() {
	await requireAdminRole("mod", "/admin/sponsor-lines");
	return (
		<StaffPage
			description="A labelled ad line in chat. Titan+ members and players under 18 never see it."
			title="Sponsor lines"
		>
			<SponsorLinesManager />
		</StaffPage>
	);
}

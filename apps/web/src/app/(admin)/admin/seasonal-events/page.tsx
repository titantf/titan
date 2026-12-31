import type { Metadata } from "next";

import { SeasonalEventsManager } from "@/components/admin/events/seasonal-manager";
import { StaffPage } from "@/components/admin/kit/surface";
import { requireAdminAccess } from "@/components/admin/require-role";

export const metadata: Metadata = { title: "Seasonal events" };

/**
 * The events on /events/seasonal (titantf/titan#144): add, change, hide and
 * delete them. Admins, or the role the owner chose (#498), like the API it
 * reads and writes (apps/server/src/routes/admin/seasonal-events.ts).
 */
export default async function AdminSeasonalEventsPage() {
	await requireAdminAccess("seasonalEvents", "/admin/seasonal-events");
	return (
		<StaffPage
			description="Tell players about the big events of the year. This page does not start one."
			title="Seasonal events"
		>
			<SeasonalEventsManager />
		</StaffPage>
	);
}

import type { Metadata } from "next";

import { EventDatesPanel } from "@/components/admin/event-dates-panel";
import { StaffPage } from "@/components/admin/kit/surface";
import { requireAdminRole } from "@/components/admin/require-role";
import { AdminSettingsSearch } from "@/components/admin/search/admin-settings-search";

export const metadata: Metadata = { title: "Event and season dates" };

/**
 * When running events, passes and seasons end (#872), editable in one place
 * so an extension needs no code change. Admins only, like the API it reads
 * and writes (`GET /api/admin/event-dates`, `PATCH /api/admin/event-dates/:key`,
 * apps/server/src/routes/admin/event-dates.ts).
 */
export default async function AdminEventDatesPage() {
	await requireAdminRole("admin", "/admin/event-dates");
	return (
		<StaffPage
			description="Move the end of an event, pass or season. The site and the game follow."
			title="Event and season dates"
		>
			<AdminSettingsSearch>
				<EventDatesPanel />
			</AdminSettingsSearch>
		</StaffPage>
	);
}

import type { Metadata } from "next";

import { FlagsPanel } from "@/components/admin/flags-panel";
import { StaffPage } from "@/components/admin/kit/surface";
import { requireAdminRole } from "@/components/admin/require-role";
import { AdminSettingsSearch } from "@/components/admin/search/admin-settings-search";

export const metadata: Metadata = { title: "Site features" };

/**
 * Feature flags (registry: `@hype/contracts/flag-registry`). Admins only,
 * like the API it reads and switches (`GET /api/admin/flags`,
 * `PUT /api/admin/flags/:key`, apps/server/src/routes/admin/flags.ts).
 */
export default async function AdminFlagsPage() {
	await requireAdminRole("admin", "/admin/flags");
	return (
		<StaffPage
			description="Turn site features on or off for everyone. Changes reach every page within a minute."
			title="Site features"
		>
			<AdminSettingsSearch>
				<FlagsPanel />
			</AdminSettingsSearch>
		</StaffPage>
	);
}

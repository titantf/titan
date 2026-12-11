import type { Metadata } from "next";

import { FlagsPanel } from "@/components/admin/flags-panel";
import { requireAdminRole } from "@/components/admin/require-role";
import { PageContainer, PageHeader } from "@/components/site/page-header";

export const metadata: Metadata = { title: "Feature flags" };

/**
 * Feature flags (registry: `@hype/contracts/flag-registry`). Admins only,
 * like the API it reads and switches (`GET /api/admin/flags`,
 * `PUT /api/admin/flags/:key`, apps/server/src/routes/admin/flags.ts).
 */
export default async function AdminFlagsPage() {
	await requireAdminRole("admin", "/admin/flags");
	return (
		<PageContainer className="max-w-3xl space-y-8">
			<PageHeader
				description="Turn site features on or off for everyone. Changes reach every page within a minute."
				title="Feature flags"
			/>
			<FlagsPanel />
		</PageContainer>
	);
}

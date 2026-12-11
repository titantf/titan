// Admin tooling for quests, battle pass campaigns and contracts (no legacy page).
import type { Metadata } from "next";

import { requireAdminRole } from "@/components/admin/require-role";
import type { AdminOverview } from "@/components/progression/admin";
import { ProgressionAdmin } from "@/components/progression/admin";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { apiGetForPage } from "@/lib/api";

export const metadata: Metadata = { title: "Progression" };

export default async function ProgressionAdminPage() {
	await requireAdminRole("admin", "/admin/progression");
	const data = await apiGetForPage<AdminOverview>(
		"/api/progression/admin/overview",
		undefined,
		{ callbackURL: "/admin/progression" }
	);
	return (
		<PageContainer>
			<PageHeader
				description="Quests, battle passes and contracts."
				title="Progression"
			/>
			<ProgressionAdmin data={data} />
		</PageContainer>
	);
}

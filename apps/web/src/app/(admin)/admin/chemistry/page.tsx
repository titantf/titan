import { hasRole } from "@hype/auth/role-rank";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import type { Metadata } from "next";

import { requireAdminRole } from "@/components/admin/require-role";
import { AdminGrant } from "@/components/chemistry/admin-grant";
import { AdminRuns } from "@/components/chemistry/admin-runs";
import { PageContainer, PageHeader } from "@/components/site/page-header";

export const metadata: Metadata = { title: "Chemistry Sets" };

/** Chemistry Sets: every run (admin, read only) and set grants (root). */
export default async function ChemistryAdminPage() {
	const me = await requireAdminRole("admin", "/admin/chemistry");
	const isRoot = hasRole(me.user.role, "root");
	return (
		<PageContainer className="max-w-6xl">
			<PageHeader
				description="Players' Chemistry Sets, and set grants for events and prizes."
				title="Chemistry Sets"
			/>
			<div className="space-y-6">
				{isRoot ? (
					<Card>
						<CardHeader>
							<CardTitle>Grant a set</CardTitle>
							<CardDescription>
								Root only. Adds an unopened set to the player's inventory.
							</CardDescription>
						</CardHeader>
						<CardContent>
							<AdminGrant
								me={{ steamId: me.user.steamId ?? me.profile?.steamId ?? "" }}
							/>
						</CardContent>
					</Card>
				) : null}
				<AdminRuns />
			</div>
		</PageContainer>
	);
}

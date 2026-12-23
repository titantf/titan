import { hasRole } from "@hype/auth/role-rank";
import { Button } from "@hype/ui/components/button";
import type { Metadata } from "next";
import Link from "next/link";

import { requireAdminRole } from "@/components/admin/require-role";
import { AdminConsole } from "@/components/commerce/admin-console/admin-console";
import { PageContainer, PageHeader } from "@/components/site/page-header";

export const metadata: Metadata = { title: "Commerce admin" };

/** edit.php: Titan Plus grants, gems / credits, promo codes, stock (admin+, grants root). */
export default async function CommerceAdminPage() {
	const me = await requireAdminRole("admin", "/admin/commerce");
	return (
		<PageContainer className="max-w-7xl">
			<PageHeader
				actions={
					<Button
						nativeButton={false}
						render={<Link href="/admin/commerce/orders" />}
					>
						Gem orders queue
					</Button>
				}
				description="Titan+ subscribers, gems, credits, promo codes, exchange stock and daily shop deals."
				title="Edit players"
			/>
			<AdminConsole isRoot={hasRole(me.user.role, "root")} />
		</PageContainer>
	);
}

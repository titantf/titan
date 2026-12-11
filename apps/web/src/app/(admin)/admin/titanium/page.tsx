import type { Metadata } from "next";

import { requireAdminRole } from "@/components/admin/require-role";
import { TitaniumForm } from "@/components/inventory/titanium-form";
import { PageContainer, PageHeader } from "@/components/site/page-header";

export const metadata: Metadata = { title: "Titanium Distributor" };

/** external/admin/titanium.php + titanium.php (mod and above). */
export default async function TitaniumPage() {
	const me = await requireAdminRole("admin", "/admin/titanium");
	return (
		<PageContainer>
			<PageHeader
				description="Grant Titanium-quality variants of items to players (events, giveaways)."
				title="Titanium Distributor"
			/>
			<TitaniumForm
				me={{
					name: me.profile?.name ?? me.user.name,
					steamId: me.user.steamId ?? me.profile?.steamId ?? "",
				}}
			/>
		</PageContainer>
	);
}

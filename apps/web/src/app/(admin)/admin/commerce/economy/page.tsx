import { Button } from "@hype/ui/components/button";
import type { Metadata, Route } from "next";
import Link from "next/link";

import { StaffPage } from "@/components/admin/kit/surface";
import { requireAdminRole } from "@/components/admin/require-role";
import { EconomyDashboard } from "@/components/commerce/admin-economy";
import { economyLedgerHref } from "@/components/commerce/economy-paths";

export const metadata: Metadata = { title: "Economy" };

type Params = Record<string, string | string[] | undefined>;

/** /admin/commerce/economy?currency&range&country: the whole economy. */
export default async function AdminEconomyPage({
	searchParams,
}: {
	searchParams: Promise<Params>;
}) {
	await requireAdminRole("admin", "/admin/commerce/economy");
	const { country } = await searchParams;
	const place = typeof country === "string" && country ? country : null;
	return (
		<StaffPage
			actions={
				<>
					<Button
						nativeButton={false}
						render={<Link href={economyLedgerHref(place)} />}
						variant="outline"
					>
						{place ? `Every entry in ${place}` : "Every entry"}
					</Button>
					<Button
						nativeButton={false}
						render={<Link href={"/admin/commerce/ledger" as Route} />}
						variant="outline"
					>
						Find a player
					</Button>
				</>
			}
			description="What all players hold, what came in and went out, by country, and who holds the most. Open a country or a player to see their ledger."
			title="Economy"
		>
			<EconomyDashboard />
		</StaffPage>
	);
}

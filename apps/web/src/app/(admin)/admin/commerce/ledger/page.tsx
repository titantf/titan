import { Button } from "@hype/ui/components/button";
import type { Metadata, Route } from "next";
import Link from "next/link";

import { StaffPage } from "@/components/admin/kit/surface";
import { requireAdminRole } from "@/components/admin/require-role";
import { LedgerPlayerSearch } from "@/components/commerce/admin-ledger";
import { LedgerCheckPanel } from "@/components/commerce/admin-ledger-check";

export const metadata: Metadata = { title: "Ledger" };

/** Pick a player to open their whole ledger. */
export default async function AdminLedgerSearchPage() {
	await requireAdminRole("admin", "/admin/commerce/ledger");
	return (
		<StaffPage
			actions={
				<Button
					nativeButton={false}
					render={<Link href={"/admin/commerce/economy" as Route} />}
					variant="outline"
				>
					Whole economy
				</Button>
			}
			description="Find a player by name or SteamID to see every change to their XP, credits, gems, lucky coins and daily tokens, and who made it."
			title="Ledger"
		>
			<LedgerPlayerSearch />
			<LedgerCheckPanel />
		</StaffPage>
	);
}

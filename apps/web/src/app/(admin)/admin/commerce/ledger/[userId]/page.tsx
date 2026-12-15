import type { AdminUserDetail } from "@hype/contracts/admin";
import { Button } from "@hype/ui/components/button";
import type { Metadata, Route } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { requireAdminRole } from "@/components/admin/require-role";
import { PlayerLedgerCheck } from "@/components/commerce/admin-ledger-check";
import { HistoryView } from "@/components/commerce/exchange/history-view";
import { apiGetForPage } from "@/lib/api";

export const metadata: Metadata = { title: "Player ledger" };

const OBJECT_ID = /^[a-f0-9]{24}$/i;

type Params = Record<string, string | string[] | undefined>;

const one = (value: string | string[] | undefined) =>
	typeof value === "string" ? value : undefined;

/** /admin/commerce/ledger/[userId]?view&currency&kind&from&to: one player's ledger. */
export default async function AdminPlayerLedgerPage({
	params,
	searchParams,
}: {
	params: Promise<{ userId: string }>;
	searchParams: Promise<Params>;
}) {
	const { userId } = await params;
	const path = `/admin/commerce/ledger/${userId}`;
	await requireAdminRole("admin", path);
	if (!OBJECT_ID.test(userId)) {
		notFound();
	}
	const [detail, query] = await Promise.all([
		apiGetForPage<AdminUserDetail>(`/api/admin/users/${userId}`, undefined, {
			callbackURL: path,
		}),
		searchParams,
	]);
	const name = detail.profile?.name || detail.user.name || "No name";
	return (
		<HistoryView
			actions={
				<>
					<Button
						nativeButton={false}
						render={<Link href={`/admin/users/${userId}` as Route} />}
						variant="outline"
					>
						Player
					</Button>
					<Button
						nativeButton={false}
						render={<Link href={`/admin/commerce/orders/${userId}` as Route} />}
						variant="outline"
					>
						Orders
					</Button>
				</>
			}
			className="max-w-7xl"
			description={`Every change to ${name}'s XP, credits, gems, lucky coins and daily tokens, and every item they got or gave away, newest first.`}
			initial={{
				currency: one(query.currency),
				from: one(query.from),
				kind: one(query.kind),
				to: one(query.to),
				view: one(query.view),
			}}
			notice={<PlayerLedgerCheck userId={userId} />}
			scope={{
				api: `/api/admin/ledger/${userId}`,
				csvName: name,
				empty:
					"Changes to this player's XP, credits, gems and coins are listed here as they happen.",
				emptyItems:
					"Items this player unboxes, buys, trades, sells or wins are listed here as they happen.",
				page: path,
			}}
			title={`Ledger: ${name}`}
		/>
	);
}

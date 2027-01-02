import type { AdminUserDetail } from "@hype/contracts/admin";
import { Button } from "@hype/ui/components/button";
import type { Route } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { ComponentProps, ReactNode } from "react";

import { requireAdminRole } from "@/components/admin/require-role";
import { PlayerLedgerCheck } from "@/components/commerce/admin-ledger-check";
import { HistoryView } from "@/components/commerce/exchange/history-view";
import type { LedgerView } from "@/config/ledger-pages";
import { apiGetForPage } from "@/lib/api";
import { type PageSearchParams, paramOf } from "@/lib/search-query";

const OBJECT_ID = /^[a-f0-9]{24}$/i;

/**
 * /admin/commerce/ledger/[userId] and its `items` page
 * (`?currency&kind&from&to`): one player's ledger.
 */
export async function PlayerLedgerRoute({
	children,
	csv,
	params,
	searchParams,
	view,
}: {
	/** The rows of this view (HistoryView). */
	children: ReactNode;
	csv?: ComponentProps<typeof HistoryView>["csv"];
	params: Promise<{ userId: string }>;
	searchParams: Promise<PageSearchParams>;
	view: LedgerView;
}) {
	const { userId } = await params;
	const page = `/admin/commerce/ledger/${userId}`;
	const itemsPage = `${page}/items`;
	const path = view === "items" ? itemsPage : page;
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
			csv={csv}
			description={`Every change to ${name}'s XP, credits, gems, lucky coins and reward tickets, and every item they got or gave away, newest first.`}
			initial={{
				currency: paramOf(query, "currency"),
				from: paramOf(query, "from"),
				kind: paramOf(query, "kind"),
				to: paramOf(query, "to"),
			}}
			notice={<PlayerLedgerCheck userId={userId} />}
			scope={{
				api: `/api/admin/ledger/${userId}`,
				empty:
					"Changes to this player's XP, credits, gems, coins and reward tickets are listed here as they happen.",
				items: {
					empty:
						"Items this player unboxes, buys, trades, sells or wins are listed here as they happen.",
					page: itemsPage,
				},
				page,
			}}
			title={`Ledger: ${name}`}
			view={view}
		>
			{children}
		</HistoryView>
	);
}

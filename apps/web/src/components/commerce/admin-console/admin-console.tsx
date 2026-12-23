"use client";

import { AdminCoupons } from "../admin-coupons";
import { DealsAdmin } from "../daily-deals/deals-admin";
import { GrantPanel } from "./grant-panel";
import { PromoCodeCard } from "./promo-code-card";
import { StockEditor } from "./stock-editor";

/**
 * Edit players: give Titan+, gems, credits or giveaway gems to one player,
 * add promo codes (root), item stock, the shop's daily deals (root), and every
 * code with search, filters and sort.
 */
export function AdminConsole({ isRoot }: { isRoot: boolean }) {
	return (
		<div className="space-y-6">
			{isRoot ? (
				<div className="grid items-start gap-4 xl:grid-cols-2">
					<GrantPanel />
					<PromoCodeCard />
				</div>
			) : (
				<p className="text-muted-foreground text-sm">
					Giving Titan+, gems or credits and adding promo codes need the root
					role. You can still edit stock and switch codes off below.
				</p>
			)}
			<StockEditor />
			{isRoot ? <DealsAdmin /> : null}
			<AdminCoupons isRoot={isRoot} />
		</div>
	);
}

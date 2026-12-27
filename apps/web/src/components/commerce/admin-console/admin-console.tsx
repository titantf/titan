"use client";

import { AdminCoupons } from "../admin-coupons";
import { BundlesAdmin } from "../bundles/bundles-admin";
import { DealsAdmin } from "../daily-deals/deals-admin";
import { BirthdayVoucherCard } from "./birthday-voucher-card";
import { CreatorCodesCard } from "./creator-codes-card";
import { GrantPanel } from "./grant-panel";
import { PromoCodeCard } from "./promo-code-card";
import { StockEditor } from "./stock-editor";
import { VouchersCard } from "./vouchers-card";

/**
 * Gifts, codes and deals: give Titan+, gems, credits or giveaway gems to one player,
 * add promo codes (root), item stock, the shop's daily deals and bundles
 * (root), every code with search, filters and sort, the shop vouchers (#202),
 * the birthday gift (root, #222) and the creator codes (#538). The console search lands on each part by its id (#1126).
 */
export function AdminConsole({ isRoot }: { isRoot: boolean }) {
	return (
		<div className="space-y-6">
			{isRoot ? (
				<div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-2">
					<div id="commerce-grant">
						<GrantPanel />
					</div>
					<div id="commerce-promo">
						<PromoCodeCard />
					</div>
				</div>
			) : (
				<p className="text-muted-foreground text-sm">
					Giving Titan+, gems or credits and adding promo codes need the root
					role. You can still edit stock and switch codes off below.
				</p>
			)}
			<div id="commerce-stock">
				<StockEditor />
			</div>
			{isRoot ? (
				<>
					<div id="commerce-deals">
						<DealsAdmin />
					</div>
					<div id="commerce-bundles">
						<BundlesAdmin />
					</div>
				</>
			) : null}
			<div id="commerce-codes">
				<AdminCoupons isRoot={isRoot} />
			</div>
			<div id="commerce-vouchers">
				<VouchersCard isRoot={isRoot} />
			</div>
			{isRoot ? (
				<div id="commerce-birthday">
					<BirthdayVoucherCard />
				</div>
			) : null}
			<div id="commerce-creators">
				<CreatorCodesCard isRoot={isRoot} />
			</div>
		</div>
	);
}

"use client";

import { CouponsCard } from "./coupons-card";
import { StaffActionCard } from "./staff-action-card";
import { STAFF_ACTIONS } from "./staff-actions";
import { StockEditor } from "./stock-editor";

/** edit.php: Titan+ grants, gems, credits, promo codes, giveaway gems + stock. */
export function AdminConsole({ isRoot }: { isRoot: boolean }) {
	return (
		<div className="space-y-6">
			{isRoot ? (
				<div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
					{STAFF_ACTIONS.map((action) => (
						<StaffActionCard action={action} key={action.title} />
					))}
				</div>
			) : (
				<p className="text-muted-foreground text-sm">
					Grants and promo codes require the root role.
				</p>
			)}
			<StockEditor />
			<CouponsCard />
		</div>
	);
}

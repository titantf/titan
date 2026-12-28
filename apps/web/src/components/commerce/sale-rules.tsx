"use client";

import type { SaleRules } from "@hype/contracts/commerce";
import { Badge } from "@hype/ui/components/badge";
import { cn } from "@hype/ui/lib/utils";

import { ViewerDate } from "@/components/core/viewer-date";
import { formatNumber } from "@/lib/format";
import { lastSaleMoment } from "./sale-block";

/** "3 of 25 left"; "Limited to 25" where the copies sold are not known. */
function limitText({ left, limit }: SaleRules): string | null {
	if (limit === null) {
		return null;
	}
	if (left === null) {
		return `Limited to ${formatNumber(limit)}`;
	}
	return left > 0
		? `${formatNumber(left)} of ${formatNumber(limit)} left`
		: "Sold out";
}

/**
 * Who can buy an item and when (#1811, #312): "Titan+ only", "3 of 25 left",
 * "From Mar 1", "Until Mar 4". The one place that says it: the shop card, the
 * item's window, the cart, a bundle and the catalog page. Nothing without a
 * rule.
 */
export function SaleRuleBadges({
	rules,
	className,
	small = false,
}: {
	rules?: SaleRules;
	className?: string;
	/** On a tile: smaller, and the day without its time. */
	small?: boolean;
}) {
	if (!rules) {
		return null;
	}
	const limit = limitText(rules);
	const size = small ? "h-4 px-1.5 text-[10px]" : undefined;
	const notYet =
		rules.startsAt !== null && Date.parse(rules.startsAt) > Date.now();
	const ended = rules.endsAt !== null && Date.parse(rules.endsAt) <= Date.now();
	return (
		<span className={cn("flex flex-wrap items-center gap-1.5", className)}>
			{rules.plusOnly ? (
				<Badge className={size} variant="outline">
					Titan+ only
				</Badge>
			) : null}
			{limit ? (
				<Badge className={size} variant="outline">
					{limit}
				</Badge>
			) : null}
			{notYet ? (
				<Badge className={size} suppressHydrationWarning variant="outline">
					From{" "}
					<ViewerDate at={rules.startsAt} format={small ? "day" : "time"} />
				</Badge>
			) : null}
			{rules.endsAt ? (
				<Badge className={size} suppressHydrationWarning variant="outline">
					{ended ? (
						"Sale ended"
					) : (
						<>
							Until{" "}
							{small ? (
								<ViewerDate at={lastSaleMoment(rules.endsAt)} format="day" />
							) : (
								<ViewerDate at={rules.endsAt} format="time" />
							)}
						</>
					)}
				</Badge>
			) : null}
		</span>
	);
}

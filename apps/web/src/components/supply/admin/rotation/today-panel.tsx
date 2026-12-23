"use client";

import type {
	SupplyDropAdmin,
	SupplyDropPick,
} from "@hype/contracts/supply-drop";
import { useId } from "react";
import { useNow } from "@/hooks/use-now";

import { durationLabel, utcLabel } from "../../format";
import type { OrdersOfferFilter } from "../orders-queue";
import { CompactPicks, PickList } from "./pick-list";
import { dateLabel, dayLabel, picksOf, soldLabel } from "./rotation-format";

/** Time to the next 00:00 UTC rotation, by the server's clock. */
function Countdown({ nextAt, skew }: { nextAt: string; skew: number }) {
	const now = useNow(1000);
	const left = Date.parse(nextAt) - (now + skew);
	return (
		<p className="text-sm tabular-nums" title={utcLabel(nextAt)}>
			{left > 0 ? (
				<>
					<span className="text-muted-foreground">Next rotation in </span>
					<span className="font-medium">{durationLabel(left)}</span>
				</>
			) : (
				<span className="text-muted-foreground">
					The next rotation is starting
				</span>
			)}
		</p>
	);
}

function Shelf({
	title,
	off,
	picks,
	onBuyers,
}: {
	title: string;
	/** The shelf is turned off in the settings. */
	off: boolean;
	picks: SupplyDropPick[];
	onBuyers: (offer: OrdersOfferFilter) => void;
}) {
	return (
		<div className="space-y-2">
			<h4 className="flex flex-wrap items-baseline gap-x-2 font-medium text-sm">
				{title}
				<span className="font-normal text-muted-foreground text-xs">
					{picks.length > 0 ? soldLabel(picks) : "Nothing today"}
					{off ? ". Off from the next rotation" : ""}
				</span>
			</h4>
			{picks.length > 0 ? <PickList onBuyers={onBuyers} picks={picks} /> : null}
		</div>
	);
}

/** Today's picks with their sales, the countdown and the last 7 days. */
export function TodayPanel({
	view,
	skew,
	onBuyers,
}: {
	view: SupplyDropAdmin;
	/** Server clock minus this device's (ms). */
	skew: number;
	onBuyers: (offer: OrdersOfferFilter) => void;
}) {
	const headingId = useId();
	const picks = view.current?.picks ?? [];
	// Put on sale before the shop had the daily deals; they run to their end.
	const deals = picksOf(picks, "deal");
	return (
		<section
			aria-labelledby={headingId}
			className="space-y-4 rounded-xl bg-card p-4"
		>
			<div className="flex flex-wrap items-baseline justify-between gap-2">
				<h3 className="font-semibold text-base" id={headingId}>
					Today's rotation
					<span className="ml-2 font-normal text-muted-foreground text-sm">
						{dateLabel(view.today)} (UTC)
					</span>
				</h3>
				<Countdown nextAt={view.nextAt} skew={skew} />
			</div>
			{view.current ? (
				<div className="grid gap-4 lg:grid-cols-2">
					<Shelf
						off={!view.settings.enabled}
						onBuyers={onBuyers}
						picks={picksOf(picks, "drop")}
						title="Daily drop"
					/>
					{deals.length > 0 ? (
						<Shelf off onBuyers={onBuyers} picks={deals} title="Daily deals" />
					) : null}
				</div>
			) : (
				<p className="text-muted-foreground text-sm">
					{view.settings.enabled
						? "No rotation today: nothing could be picked yet. The job tries again every minute."
						: "No rotation today: the daily drop is off."}
				</p>
			)}
			{view.history.length > 0 ? (
				<details className="group rounded-lg bg-tint p-2">
					<summary className="cursor-pointer select-none font-medium text-sm">
						Last 7 days
						<span className="ml-2 font-normal text-muted-foreground text-xs">
							{view.history.length === 1
								? "1 rotation"
								: `${view.history.length} rotations`}
						</span>
					</summary>
					<div className="mt-2 space-y-3">
						{view.history.map((day) => (
							<div key={day.day}>
								<p className="font-medium text-xs">
									{dayLabel(day.day, view.today)}
									<span className="ml-2 font-normal text-muted-foreground">
										{day.day}, {soldLabel(day.picks)}
									</span>
								</p>
								<CompactPicks picks={day.picks} />
							</div>
						))}
					</div>
				</details>
			) : null}
		</section>
	);
}

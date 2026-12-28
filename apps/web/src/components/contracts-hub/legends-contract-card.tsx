import type {
	Legend,
	LegendOrder,
	LegendsHunt,
} from "@hype/contracts/legends-hunt";
import { compactNumber, fullNumber } from "@hype/contracts/number-format";
import { cn } from "@hype/ui/lib/utils";
import { ArrowRightIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";

import { LegendHealthBar } from "@/components/legends/legend-health-bar";
import {
	FIGHT_HREF,
	ORDER_STATUS_LABEL,
	orderPercent,
	ordersFilledText,
} from "@/components/legends/legends-fight-text";
import { LegendsHuntTime } from "@/components/legends/legends-hunt-time";
import { LegendsRotation } from "@/components/legends/legends-rotation";
import {
	type StageState,
	stageLegend,
} from "@/components/legends/legends-stage";
import { LegendsTimeLeft } from "@/components/legends/legends-time-left";

/** The bar and label colour of an order by its state. */
const ORDER_TONE: Record<LegendOrder["status"], string> = {
	closed: "bg-muted-foreground",
	filled: "bg-success",
	missed: "bg-destructive",
	open: "bg-brand",
};

/** One of today's orders: label, state, a slim bar and the numbers. */
function OrderRow({ order }: { order: LegendOrder }) {
	const percent = orderPercent(order);
	const { goal, progress } = order;
	const filled = order.status === "filled";
	const numbers = `${fullNumber(progress)} of ${fullNumber(goal)}`;
	return (
		<li className="grid gap-1">
			<div className="flex items-baseline justify-between gap-3 text-sm">
				<span className="min-w-0 font-semibold">{order.label}</span>
				<span
					className={cn(
						"shrink-0 font-semibold text-xs",
						filled ? "text-success" : "text-muted-foreground"
					)}
				>
					{ORDER_STATUS_LABEL[order.status]}
				</span>
			</div>
			<div
				aria-label={order.label}
				aria-valuemax={goal}
				aria-valuemin={0}
				aria-valuenow={Math.min(progress, goal)}
				aria-valuetext={numbers}
				className="h-2 overflow-hidden rounded-full bg-foreground/10"
				role="progressbar"
			>
				<span
					className={cn("block h-full rounded-full", ORDER_TONE[order.status])}
					style={{ width: `${percent}%` }}
				/>
			</div>
			<p
				aria-hidden="true"
				className="flex justify-between text-muted-foreground text-xs tabular-nums"
			>
				<span title={numbers}>
					{compactNumber(progress)} of {compactNumber(goal)}
				</span>
				<span>{percent}%</span>
			</p>
		</li>
	);
}

/** Today's orders with the time left in the order day, or when they start. */
function TodaysOrders({ awake, legend }: { awake: boolean; legend: Legend }) {
	const orders = legend.fight?.orders ?? [];
	const endsAt = orders[0]?.endsAt;
	return (
		<div className="min-w-0">
			<div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
				<h3 className="font-display font-extrabold text-lg uppercase leading-none">
					Today's orders
				</h3>
				{endsAt ? (
					<p className="text-muted-foreground text-xs">
						{ordersFilledText(orders)} ·{" "}
						<LegendsTimeLeft ended="New orders any moment" until={endsAt} />
					</p>
				) : null}
			</div>
			{orders.length > 0 ? (
				<ul className="mt-3 grid gap-3">
					{orders.map((order) => (
						<OrderRow key={order.code} order={order} />
					))}
				</ul>
			) : (
				<p className="mt-3 text-muted-foreground text-sm">
					{awake ? (
						"Its orders start with its next turn as the target."
					) : (
						<>
							Three orders a day start when {legend.name} wakes,{" "}
							<LegendsHuntTime value={legend.wakesAt} />.
						</>
					)}
				</p>
			)}
		</div>
	);
}

/**
 * The legend hunt as the contracts page's community contract (#775): the
 * legend at the front with its shared health bar and phase, today's three
 * orders with their progress and time left, the vote while it is open, and
 * a link to the fight. Before the first wakes, the next one and when its
 * orders start. Null when neither is known (the page shows the strip).
 */
/** The card's title for each state of the stage. */
const HEADINGS: Record<StageState, (name: string) => string> = {
	next: (name) => `${name} wakes next`,
	target: (name) => `Defeat ${name}`,
};

export function LegendsContractCard({
	className,
	hunt,
	now = new Date(),
}: {
	className?: string;
	hunt: LegendsHunt;
	/** The moment that picks the rotation's turn (tests set it). */
	now?: Date;
}) {
	const pick = stageLegend(hunt.legends, now);
	if (!pick) {
		return null;
	}
	const { legend, state } = pick;
	const awake = state === "target";
	const fight = awake ? legend.fight : null;
	const vote = fight?.vote.open ? fight.vote : null;
	const titleId = "legends-contract-title";
	return (
		<section
			aria-labelledby={titleId}
			className={cn(
				"grid gap-5 rounded-2xl bg-muted/60 p-4 md:grid-cols-2 md:p-5",
				className
			)}
		>
			<div className="min-w-0">
				<p className="flex flex-wrap items-center gap-2 text-muted-foreground text-xs">
					<span className="rounded-full bg-brand px-2 py-0.5 font-semibold text-[10px] text-brand-foreground uppercase tracking-wider">
						Community contract
					</span>
					<span>
						Legend {legend.numeral}
						{fight ? ` · ${fight.phaseLabel}` : ""}
					</span>
				</p>
				<h2
					className="mt-2 font-display font-extrabold text-2xl uppercase leading-none"
					id={titleId}
				>
					{HEADINGS[state](legend.name)}
				</h2>
				{awake ? (
					<LegendHealthBar
						className="mt-3"
						health={legend.health}
						maxHealth={legend.maxHealth}
						name={legend.name}
					/>
				) : null}
				{state === "next" ? (
					<p className="mt-2 text-muted-foreground text-sm">
						Wakes <LegendsHuntTime value={legend.wakesAt} />. Every player
						shares its one health bar.
					</p>
				) : null}
				{state === "next" ? null : (
					<LegendsRotation className="mt-3" compact legends={hunt.legends} />
				)}
				{fight ? (
					<p className="mt-2 text-muted-foreground text-sm">
						{fight.phaseText}
					</p>
				) : null}
				{vote ? (
					<p className="mt-2 text-sm">
						<b>Vote open</b> on how to fight it,{" "}
						<LegendsTimeLeft ended="closing now" until={vote.closesAt} />.
					</p>
				) : null}
				<Link
					className="mt-4 inline-flex h-10 items-center gap-1.5 rounded-full bg-brand px-4 font-semibold text-brand-foreground text-sm outline-none transition-colors hover:bg-brand/90 focus-visible:ring-2 focus-visible:ring-ring"
					href={FIGHT_HREF as Route}
				>
					{state === "next" ? "See the legends" : "Join the fight"}
					<ArrowRightIcon aria-hidden="true" className="size-4" />
				</Link>
			</div>
			<TodaysOrders awake={state !== "next"} legend={legend} />
		</section>
	);
}

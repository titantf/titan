import {
	LEGEND_ORDER_FILL_SHARE,
	LEGEND_ORDER_LATE_HOURS,
	LEGEND_ORDER_MISS_SHARE,
	type Legend,
	type LegendOrder,
	legendOrderEndText,
} from "@hype/contracts/legends-hunt";
import { compactNumber, fullNumber } from "@hype/contracts/number-format";

import {
	ORDER_STATUS_LABEL,
	orderPercent,
	ordersFilledText,
	validTime,
} from "./legends-fight-text";
import { LegendsHuntTime } from "./legends-hunt-time";
import { LegendsTimeLeft } from "./legends-time-left";

const share = (value: number) => `${Math.round(value * 100)}%`;

/** One order: what to do, how far the community got, and its state. */
function Order({ order }: { order: LegendOrder }) {
	const percent = orderPercent(order);
	const { goal, progress } = order;
	const numbers = `${fullNumber(progress)} of ${fullNumber(goal)}`;
	const short = `${compactNumber(progress)} of ${compactNumber(goal)}`;
	return (
		<li className="rotl-order" data-status={order.status}>
			<div className="rotl-order-head">
				<span className="rotl-order-label">{order.label}</span>
				<span className="rotl-order-status">
					{ORDER_STATUS_LABEL[order.status]}
				</span>
			</div>
			<div
				aria-label={order.label}
				aria-valuemax={order.goal}
				aria-valuemin={0}
				aria-valuenow={Math.min(order.progress, order.goal)}
				aria-valuetext={numbers}
				className="rotl-order-bar"
				role="progressbar"
			>
				<span style={{ width: `${percent}%` }} />
			</div>
			<p aria-hidden="true" className="rotl-order-numbers">
				<span title={numbers}>{short}</span>
				<b>{percent}%</b>
			</p>
		</li>
	);
}

/** When the orders start: the wake time only when it is a real date. */
function WakeLine({ legend }: { legend: Legend }) {
	if (!validTime(legend.wakesAt)) {
		return `Three orders a day start when ${legend.name} wakes.`;
	}
	return (
		<>
			Three orders a day start when {legend.name} wakes,{" "}
			<LegendsHuntTime value={legend.wakesAt} />.
		</>
	);
}

/**
 * Today's community orders against the legend on the stage: each with its
 * progress, the time left in the order day, and what filling or missing one
 * does to the bar. Before the legend wakes, when they start.
 */
export function FightOrders({ legend }: { legend: Legend }) {
	const orders = legend.fight?.orders ?? [];
	const titleId = "rotl-orders-title";
	const endsAt = orders[0]?.endsAt;
	return (
		<section aria-labelledby={titleId} className="rotl-board-card rotl-orders">
			<header className="rotl-board-head">
				<h4 id={titleId}>Today's orders</h4>
				{endsAt ? (
					<p>
						{ordersFilledText(orders)} ·{" "}
						<LegendsTimeLeft ended="New orders any moment" until={endsAt} />
					</p>
				) : null}
			</header>
			{orders.length > 0 ? (
				<ul className="rotl-order-list">
					{orders.map((order) => (
						<Order key={order.code} order={order} />
					))}
				</ul>
			) : (
				<p className="rotl-board-empty">
					{legend.status === "asleep" ? (
						<WakeLine legend={legend} />
					) : (
						"Its orders start with its next turn as the target. Robots of it beaten before then count too."
					)}
				</p>
			)}
			<p className="rotl-board-note">
				A filled order takes {share(LEGEND_ORDER_FILL_SHARE)} off its bar. A
				missed one heals it {share(LEGEND_ORDER_MISS_SHARE)}. An order that
				comes more than {LEGEND_ORDER_LATE_HOURS} hours into its day, or on the
				last day of the event, does nothing when it is missed.
			</p>
			{endsAt && validTime(endsAt) ? (
				<p className="rotl-board-note">
					Progress for the day stops at {legendOrderEndText(endsAt)}.
				</p>
			) : null}
		</section>
	);
}

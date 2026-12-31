import type { DailyWeek } from "@hype/contracts/daily-games/types";
import { cn } from "@hype/ui/lib/utils";

import { countLabel } from "@/lib/format";

import { BRASS, DailyCoin } from "./art/coin";
import { Crate } from "./art/crate";
import { RewardWords } from "./reward-words";
import { weekdayOf } from "./status";

type SlotState = "ahead" | "stamped" | "today";

interface Slot {
	bonus: boolean;
	label: string;
	number: number;
	/** For screen readers: the whole slot in words. */
	spoken: string;
	state: SlotState;
}

function slotsOf(week: DailyWeek, claimedToday: boolean): Slot[] {
	return Array.from({ length: week.size }, (_, i) => {
		const number = i + 1;
		const stamp = week.stamps[i];
		const bonus = number === week.size;
		const tail = bonus ? ", the weekly bonus" : "";
		if (stamp) {
			const weekday = weekdayOf(stamp);
			return {
				bonus,
				label: weekday,
				number,
				spoken: `Stamp ${number}: stamped on ${weekday}${tail}`,
				state: "stamped",
			};
		}
		const today = !claimedToday && number === week.stamps.length + 1;
		const idle = bonus ? "Bonus" : `Day ${number}`;
		return {
			bonus,
			label: today ? "Today" : idle,
			number,
			spoken: today
				? `Stamp ${number}: today's coin, not claimed yet${tail}`
				: `Stamp ${number}: still to come${tail}`,
			state: today ? "today" : "ahead",
		};
	});
}

function Socket({ slot }: { slot: Slot }) {
	const base =
		"relative flex aspect-square w-full items-center justify-center bg-muted";
	if (slot.bonus) {
		return (
			<span
				className={cn(
					base,
					"rounded-xl p-0.5 ring-2 ring-inset",
					slot.state === "today" ? "ring-brand-text" : "ring-border"
				)}
			>
				<Crate
					haul={slot.state === "stamped" ? "big" : null}
					number={slot.number}
				/>
			</span>
		);
	}
	if (slot.state === "stamped") {
		return (
			<span className={cn(base, "rounded-full")}>
				<DailyCoin plain />
			</span>
		);
	}
	return (
		<span
			className={cn(
				base,
				"rounded-full ring-2 ring-inset",
				slot.state === "today"
					? "text-brand-text ring-brand-text"
					: "text-muted-foreground ring-border"
			)}
		>
			<span className="font-display font-extrabold text-base tabular-nums leading-none sm:text-xl">
				{slot.number}
			</span>
		</span>
	);
}

/**
 * The week card: seven slots that fill with coins, one per claimed day, and
 * the bonus crate on the 7th. A rail between the slots fills in brass.
 */
export function WeekCard({
	week,
	claimedToday,
	daysInRow,
	missedDays,
}: {
	week: DailyWeek;
	claimedToday: boolean;
	daysInRow: number;
	missedDays: number;
}) {
	const slots = slotsOf(week, claimedToday);
	const stamped = week.stamps.length;
	const complete = stamped >= week.size;
	const railFill = stamped <= 1 ? 0 : ((stamped - 1) / (week.size - 1)) * 100;
	const nextStamp = Math.min(stamped + 1, week.size);
	let note = "Miss a day and nothing is lost. The card waits for you.";
	if (complete) {
		note = "Week complete. The bonus was paid. A new card starts tomorrow.";
	} else if (missedDays > 0 && !claimedToday) {
		note = `You missed ${countLabel(missedDays, "day")}. Nothing was lost: today's coin is stamp ${nextStamp}.`;
	}
	return (
		<section
			aria-labelledby="week-card-title"
			className="flex flex-col rounded-2xl bg-card p-4 sm:p-5"
		>
			<div className="flex items-baseline justify-between gap-3">
				<h2
					className="font-display font-extrabold text-[22px] uppercase leading-none"
					id="week-card-title"
				>
					Your week
				</h2>
				<p className="font-semibold text-brand-text text-xs tabular-nums">
					{stamped} of {week.size} stamps
					{daysInRow > 1 ? ` · ${daysInRow} days in a row` : ""}
				</p>
			</div>
			<div className="relative mt-4">
				<span
					aria-hidden="true"
					className="absolute inset-x-[7.14%] top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-muted"
				>
					<span
						className="block h-full rounded-full transition-[width] duration-500 motion-reduce:transition-none"
						style={{ backgroundColor: BRASS.face, width: `${railFill}%` }}
					/>
				</span>
				<ol className="relative grid grid-cols-7 gap-1.5 sm:gap-3">
					{slots.map((slot) => (
						<li key={slot.number}>
							<Socket slot={slot} />
							<span className="sr-only">{slot.spoken}</span>
						</li>
					))}
				</ol>
			</div>
			<div
				aria-hidden="true"
				className="mt-1.5 grid grid-cols-7 gap-1.5 text-center text-[11px] sm:gap-3 sm:text-xs"
			>
				{slots.map((slot) => (
					<span
						className={cn(
							"truncate",
							slot.state === "today"
								? "font-semibold text-brand-text"
								: "text-muted-foreground",
							slot.state === "stamped" && "text-foreground"
						)}
						key={slot.number}
					>
						{slot.label}
					</span>
				))}
			</div>
			<p className="mt-4 text-sm">{note}</p>
			<p className="mt-1 text-muted-foreground text-sm">
				The 7th stamp opens the bonus crate:{" "}
				<RewardWords rewards={week.bonus} />. One week in{" "}
				{week.bonusCosmeticOneIn} it also holds a cosmetic.
			</p>
		</section>
	);
}

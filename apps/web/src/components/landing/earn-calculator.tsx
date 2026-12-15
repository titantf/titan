"use client";

import { cn } from "@hype/ui/lib/utils";
import type { ReactNode } from "react";
import { useId, useState } from "react";
import { Num } from "@/components/core/num";
import { formatNumberFull } from "@/lib/format";

/*
 * Every number here is from the public docs (Getting started: Levels & XP,
 * and Economy): 85 XP of "Time Played" every 5 minutes, one gem every
 * 3 minutes, bonuses that add up, and a session supercharge that grows with
 * the time you stay on one server (only the highest tier counts).
 */
const TICK_MINUTES = 5;
const TICK_XP = 85;
const GEM_MINUTES = 3;
const MIN_MINUTES = 15;
const MAX_MINUTES = 360;

const SUPERCHARGE = [
	{ bonus: 1.25, label: "30 min", minutes: 30 },
	{ bonus: 1.5, label: "1 h", minutes: 60 },
	{ bonus: 2, label: "2 h", minutes: 120 },
	{ bonus: 4, label: "3 h", minutes: 180 },
	{ bonus: 6, label: "4 h", minutes: 240 },
	{ bonus: 8, label: "6 h", minutes: 360 },
] as const;

const BOOSTS = [
	{
		bonus: 4,
		id: "twilight",
		label: "Twilight hours",
		note: "00:00 to 08:59, server time",
	},
	{ bonus: 2, id: "friday", label: "Double XP Friday", note: "All day Friday" },
	{
		bonus: 0.5,
		id: "seeding",
		label: "Seeding",
		note: "Fewer than 5 players on the server",
	},
] as const;

type BoostId = (typeof BOOSTS)[number]["id"];

/** The supercharge bonus after `minutes` on the same server. */
function superchargeAt(minutes: number): number {
	const reached = SUPERCHARGE.filter((tier) => minutes >= tier.minutes);
	return reached.at(-1)?.bonus ?? 0;
}

/** XP = base x (1 + sum of bonuses), paid every five minutes. */
function sessionXp(minutes: number, flat: number): number {
	let total = 0;
	for (let at = TICK_MINUTES; at <= minutes; at += TICK_MINUTES) {
		total += TICK_XP * (1 + flat + superchargeAt(at));
	}
	return Math.round(total);
}

/** Level of a player whose whole XP is `xp` (first 25 levels cost 1,000 each). */
function levelFor(xp: number): number {
	if (xp <= 25_000) {
		return Math.max(1, Math.floor(xp / 1000));
	}
	return 25 + Math.floor((xp - 25_000) / 20_000);
}

function duration(minutes: number): string {
	const hours = Math.floor(minutes / 60);
	const rest = minutes % 60;
	if (hours === 0) {
		return `${rest} min`;
	}
	return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}

const percent = (bonus: number) => `+${Math.round(bonus * 100)}%`;

function Result({
	className,
	label,
	value,
}: {
	className?: string;
	label: string;
	value: ReactNode;
}) {
	return (
		<div className={cn("min-w-0", className)}>
			<dd className="font-black font-display text-[clamp(2.25rem,9cqw,3.75rem)] leading-none">
				{value}
			</dd>
			<dt className="mt-1 text-muted-foreground text-xs uppercase tracking-wider">
				{label}
			</dt>
		</div>
	);
}

/** Drag the time, switch bonuses on, read what one sitting pays. */
export function EarnCalculator() {
	const sliderId = useId();
	const [minutes, setMinutes] = useState(120);
	const [active, setActive] = useState<readonly BoostId[]>(["friday"]);

	const flat = BOOSTS.reduce(
		(sum, boost) => (active.includes(boost.id) ? sum + boost.bonus : sum),
		0
	);
	const charge = superchargeAt(minutes);
	const xp = sessionXp(minutes, flat);
	const gems = Math.floor(minutes / GEM_MINUTES);
	const fill = ((minutes - MIN_MINUTES) / (MAX_MINUTES - MIN_MINUTES)) * 100;

	const toggle = (id: BoostId) =>
		setActive((current) =>
			current.includes(id)
				? current.filter((entry) => entry !== id)
				: [...current, id]
		);

	return (
		<div className="@container">
			<div className="flex items-baseline justify-between gap-3">
				<label
					className="font-display font-extrabold text-2xl uppercase leading-none"
					htmlFor={sliderId}
				>
					One sitting, added up
				</label>
				<output
					className="shrink-0 font-bold font-mono text-lg"
					htmlFor={sliderId}
				>
					{duration(minutes)}
				</output>
			</div>
			<input
				aria-valuetext={`${duration(minutes)} on one server`}
				className="tl-range mt-2"
				id={sliderId}
				max={MAX_MINUTES}
				min={MIN_MINUTES}
				onChange={(event) => setMinutes(Number(event.target.value))}
				step={15}
				style={{ "--tl-fill": `${fill}%` } as React.CSSProperties}
				type="range"
				value={minutes}
			/>

			<p className="mt-1 text-muted-foreground text-sm">
				Session supercharge: stay on one server and the bonus climbs.
			</p>
			{/* Six across only from a card that can hold "+800%" six times. */}
			<ol className="mt-2 grid @md:grid-cols-6 grid-cols-3 gap-1.5">
				{SUPERCHARGE.map((tier) => {
					const reached = minutes >= tier.minutes;
					const current = reached && tier.bonus === charge;
					return (
						<li
							className={cn(
								"rounded-lg px-0.5 py-2 text-center transition-colors",
								reached
									? "bg-[var(--tl-ylw)] text-[var(--tl-ink)]"
									: "bg-muted text-muted-foreground",
								current && "ring-2 ring-foreground"
							)}
							key={tier.minutes}
						>
							<span className="block font-black font-display @[31rem]:text-lg text-base leading-none">
								{percent(tier.bonus)}
							</span>
							<span className="mt-1 block text-[11px] leading-none">
								{tier.label}
							</span>
						</li>
					);
				})}
			</ol>

			<div className="mt-4 flex flex-wrap gap-2">
				{BOOSTS.map((boost) => {
					const on = active.includes(boost.id);
					return (
						<button
							aria-pressed={on}
							className={cn(
								"rounded-full border-2 px-3.5 py-2 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
								on
									? "border-foreground bg-foreground text-background"
									: "border-foreground/20 hover:border-foreground/60"
							)}
							key={boost.id}
							onClick={() => toggle(boost.id)}
							title={boost.note}
							type="button"
						>
							<span className="font-bold text-sm">{boost.label}</span>{" "}
							<span className="font-mono text-sm opacity-80">
								{percent(boost.bonus)}
							</span>
						</button>
					);
				})}
			</div>

			{/* XP grows to "67,108": a row of its own while the card is narrow,
			    the widest of three columns once there is room. */}
			<dl className="mt-5 grid @md:grid-cols-[1.6fr_1fr_1fr] grid-cols-2 gap-3 border-foreground/10 border-t pt-4">
				<Result
					className="@md:col-span-1 col-span-2"
					label="XP for time played"
					value={<Num value={xp} />}
				/>
				<Result label="Gems" value={<Num value={gems} />} />
				<Result
					label="Level, from zero"
					value={formatNumberFull(levelFor(xp))}
				/>
			</dl>
			<p className="mt-3 text-muted-foreground text-xs leading-relaxed">
				Bonuses add up: XP = 85 every 5 minutes x (1 + all bonuses, now{" "}
				{percent(flat + charge)}). Kills, objectives, wins, quests and chests
				come on top.
			</p>
		</div>
	);
}

import type { SantaEventView } from "@hype/contracts/secret-santa";
import { cn } from "@hype/ui/lib/utils";

import {
	countdownTo,
	nextMoment,
	POSTMARKS,
	postmarkIndex,
	utcDay,
	utcStamp,
} from "./format";

const two = (n: number) => String(n).padStart(2, "0");

/**
 * The big countdown on the desk: what happens next, the time left, and the
 * moment itself in UTC. Announced politely once a minute, not every second.
 */
export function DeskCountdown({
	event,
	now,
}: {
	event: SantaEventView;
	now: number;
}) {
	const next = nextMoment(event);
	if (!next) {
		return null;
	}
	const left = countdownTo(next.at, now);
	const units = [
		{ label: "days", value: String(left.days) },
		{ label: "hours", value: two(left.hours) },
		{ label: "min", value: two(left.minutes) },
		{ label: "sec", value: two(left.seconds) },
	];
	return (
		<div>
			<p className="sd-desk-soft font-semibold text-sm">{next.label}</p>
			<p
				aria-label={`${left.days} days, ${left.hours} hours and ${left.minutes} minutes`}
				className="mt-1 flex items-end gap-3 font-display font-extrabold uppercase tabular-nums leading-none"
				role="timer"
			>
				{units.map((unit) => (
					<span aria-hidden="true" className="flex flex-col" key={unit.label}>
						<span className="text-[clamp(2rem,9vw,3.25rem)]">{unit.value}</span>
						<span className="sd-desk-soft mt-1 font-sans font-semibold text-[11px] normal-case tracking-wide">
							{unit.label}
						</span>
					</span>
				))}
			</p>
			<p className="sd-desk-soft mt-2 text-sm">{utcStamp(next.at)}</p>
		</div>
	);
}

/** One round postmark: a ring of ink with the stage and its date. */
function Postmark({
	label,
	date,
	note,
	state,
}: {
	label: string;
	date: string;
	note: string;
	state: "done" | "now" | "ahead";
}) {
	return (
		<li
			aria-current={state === "now" ? "step" : undefined}
			className={cn(
				"relative flex min-w-0 flex-1 flex-col items-center text-center",
				state === "ahead" && "opacity-55"
			)}
		>
			<svg
				aria-hidden="true"
				className="size-16 sm:size-20"
				viewBox="0 0 80 80"
			>
				<circle
					cx="40"
					cy="40"
					fill={state === "now" ? "var(--sd-wax)" : "none"}
					r="33"
					stroke={state === "now" ? "var(--sd-wax)" : "var(--sd-on-night-soft)"}
					strokeDasharray={state === "ahead" ? "3 5" : undefined}
					strokeWidth="2.5"
				/>
				<circle
					cx="40"
					cy="40"
					fill="none"
					opacity={state === "now" ? 0.5 : 0.7}
					r="26"
					stroke={
						state === "now" ? "var(--sd-cream)" : "var(--sd-on-night-soft)"
					}
					strokeWidth="1"
				/>
				{state === "done" ? (
					<path
						d="M27 41 L36 50 L54 31"
						fill="none"
						stroke="var(--sd-on-night)"
						strokeLinecap="round"
						strokeLinejoin="round"
						strokeWidth="4"
					/>
				) : (
					<path
						d="M22 34 Q31 29 40 34 T58 34 M22 46 Q31 41 40 46 T58 46"
						fill="none"
						opacity="0.9"
						stroke={
							state === "now" ? "var(--sd-cream)" : "var(--sd-on-night-soft)"
						}
						strokeLinecap="round"
						strokeWidth="2"
					/>
				)}
			</svg>
			<span className="mt-1.5 font-display font-extrabold text-sm uppercase leading-none sm:text-base">
				{label}
			</span>
			<span className="sd-desk-soft mt-1 text-[11px] leading-tight sm:text-xs">
				{state === "done" ? "Done" : `${note} ${date}`}
				{state === "now" ? (
					<span className="sr-only"> (current stage)</span>
				) : null}
			</span>
		</li>
	);
}

/**
 * The stage strip: five postmarks (Sign up, Confirm, Matched, Wrap, Open)
 * with their dates in UTC. The current one is pressed in wax red and named
 * for screen readers, so nothing depends on colour alone.
 */
export function StageStrip({ event }: { event: SantaEventView }) {
	const at = postmarkIndex(event);
	return (
		<nav aria-label="Stages of the event">
			<ol className="flex items-start gap-1 sm:gap-3">
				{POSTMARKS.map((mark, i) => {
					let state: "done" | "now" | "ahead" = "ahead";
					if (i < at) {
						state = "done";
					} else if (i === at) {
						state = "now";
					}
					return (
						<Postmark
							date={utcDay(event.schedule[mark.key])}
							key={mark.label}
							label={mark.label}
							note={mark.note}
							state={state}
						/>
					);
				})}
			</ol>
			<p className="sd-desk-soft mt-3 text-center text-xs">Dates are in UTC.</p>
		</nav>
	);
}

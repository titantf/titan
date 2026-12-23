import type { SantaEventView } from "@hype/contracts/secret-santa";

import { useShownZone } from "@/hooks/use-viewer-zone";

import { countdownTo, nextMoment, stampText } from "./format";

const two = (n: number) => String(n).padStart(2, "0");

/**
 * The big countdown on the desk: what happens next, the time left, and the
 * moment itself on the viewer's clock. Announced politely once a minute, not
 * every second.
 */
export function DeskCountdown({
	event,
	now,
}: {
	event: SantaEventView;
	now: number;
}) {
	const zone = useShownZone();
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
			<p className="sd-desk-soft mt-2 text-sm">{stampText(next.at, zone)}</p>
		</div>
	);
}

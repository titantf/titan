import { cn } from "@hype/ui/lib/utils";

import type { Row } from "./browser-model";

const pct = (n: number, of: number) =>
	`${of > 0 ? Math.min(100, (n / of) * 100) : 0}%`;

/**
 * A server's seats in one track: people, people joining (hatched), then bots
 * (servers.css, `.seat-meter`). `tone` "mode" fills the people in the colour
 * of the server's game mode (`data-mode` on a parent); "ink" in the text
 * colour. The width moves when people join. Decorative: the count next to it
 * carries the value.
 */
export function SeatMeter({
	row,
	tone = "ink",
	className,
}: {
	row: Pick<Row, "bots" | "connecting" | "humans" | "occupancy" | "slots">;
	tone?: "ink" | "mode";
	className?: string;
}) {
	const { bots, connecting, humans, occupancy, slots } = row;
	return (
		<span
			aria-hidden="true"
			className={cn("seat-meter", className)}
			data-full={occupancy === "full" ? "" : undefined}
			data-tone={tone}
		>
			<i className="seat-people" style={{ width: pct(humans, slots) }} />
			<i className="seat-joining" style={{ width: pct(connecting, slots) }} />
			<i className="seat-bots" style={{ width: pct(bots, slots) }} />
		</span>
	);
}

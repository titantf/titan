/** What the page is from January to November: when the game opens again. */
import type { SleighSeason } from "@hype/contracts/sleigh-season";

import { Countdown } from "@/components/casino/countdown";
import { SleighLateRuns } from "./sleigh-late-runs";
import "./sleigh.css";

export function SleighClosed({ season }: { season: SleighSeason }) {
	const year = season.opensAt.getUTCFullYear();
	return (
		<section aria-label="Closed" className="sleigh-closed">
			<p className="font-semibold text-white/85">The sleigh is parked.</p>
			<h2 className="mt-1 text-balance font-display font-extrabold text-4xl uppercase leading-none sm:text-5xl">
				Flies again on 1 December {year}
			</h2>
			<p className="mt-3 text-white/85">
				Opens at 00:00 UTC, in{" "}
				<Countdown endedLabel="a moment" to={season.opensAt} />, with an empty
				leaderboard.
			</p>
			<SleighLateRuns />
		</section>
	);
}

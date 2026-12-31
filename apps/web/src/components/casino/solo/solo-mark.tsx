import { SOLO_GAME_NAMES, soloText } from "@hype/contracts/solo-rules";
import { cn } from "@hype/ui/lib/utils";

import { roundMark, type SoloRound } from "./solo-state";

/** What a round paid, or where the reel of Slide stopped. */
export function SoloMark({ round }: { round: SoloRound }) {
	const { multiplier, won } = roundMark(round);
	const text = soloText(multiplier);
	return (
		<span
			className={cn(
				"inline-flex h-7 min-w-14 shrink-0 items-center justify-center rounded-md bg-tint px-1.5 font-semibold text-sm tabular-nums",
				won && "text-success"
			)}
			title={"target" in round ? `Stopped at ${text}` : `Paid ${text}`}
		>
			{text}
		</span>
	);
}

/** The viewer's last rounds in one line, newest first. */
export function LastRounds({
	game,
	rounds,
}: {
	game: keyof typeof SOLO_GAME_NAMES;
	rounds: readonly SoloRound[];
}) {
	if (rounds.length === 0) {
		return null;
	}
	return (
		<ol
			aria-label={`Your last rounds of ${SOLO_GAME_NAMES[game]}, newest first`}
			className="flex h-7 flex-wrap justify-center gap-1 overflow-hidden"
		>
			{rounds.map((round) => (
				<li key={round.number}>
					<SoloMark round={round} />
				</li>
			))}
		</ol>
	);
}

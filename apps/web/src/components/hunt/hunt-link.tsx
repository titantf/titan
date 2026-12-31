import type { HuntView } from "@hype/contracts/hunt";
import { ArrowRightIcon } from "lucide-react";
import Link from "next/link";

import { PlayerLevel } from "@/components/player/player-level";
import { PlayerPicture } from "@/components/player/player-picture";

import "./hunt.css";

/** The way to The Hunt from the seasonal events, while one runs or after the last one. */
export function HuntLink({ hunt }: { hunt: HuntView }) {
	const total = hunt.cards.length;
	const { winner, winnerCards } = hunt;
	// Cards without a player: the winner deleted their account.
	const nameless =
		winnerCards === null
			? "Nobody won the last hunt."
			: "A player won the last hunt.";
	const last = winner ? (
		<>
			{winner.name || "A player"}{" "}
			<PlayerLevel
				className="align-middle *:text-white/90"
				marks={false}
				steamId={winner.steamId}
				symbol={false}
			/>{" "}
			won the last hunt.
		</>
	) : (
		nameless
	);
	// All nine are out: nothing is hidden any more, as on the hunt's own page.
	const running =
		hunt.now.phase === "race"
			? "All nine cards are found. The first player to hold them all wins."
			: `Nine cards are hidden on our servers. ${hunt.found} of ${total} found so far.`;
	const text = hunt.state === "running" ? running : last;
	return (
		<Link
			className="hunt-panel mb-8 flex items-center gap-4 p-5 outline-none focus-visible:ring-3 focus-visible:ring-ring sm:p-6"
			data-tone="red"
			href="/hunt"
		>
			{winner ? (
				<PlayerPicture className="size-12 shrink-0" player={winner} />
			) : null}
			<span className="min-w-0 flex-1 space-y-1">
				<span className="block font-display font-extrabold text-2xl uppercase leading-none">
					The Hunt
				</span>
				<span className="block text-pretty text-sm text-white/90">{text}</span>
			</span>
			<ArrowRightIcon aria-hidden="true" className="size-6 shrink-0" />
		</Link>
	);
}

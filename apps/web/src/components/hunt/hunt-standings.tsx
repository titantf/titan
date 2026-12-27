import type { HuntStanding, HuntView } from "@hype/contracts/hunt";
import type { ReactNode } from "react";

import { PlayerCell } from "@/components/stats/player-cell";

import { emptyStandings, standingLine } from "./hunt-words";

import "./hunt.css";

/** One player: place, name, how many cards and which. */
function Row({
	hunt,
	place,
	standing: { cards, player },
	you,
}: {
	hunt: HuntView;
	place: number;
	standing: HuntStanding;
	you: boolean;
}) {
	return (
		<li
			aria-current={you || undefined}
			className="space-y-1.5 rounded-xl px-3 py-2.5 aria-[current]:bg-muted"
		>
			<div className="flex items-center gap-3">
				<span className="w-5 shrink-0 font-display font-extrabold text-lg text-muted-foreground tabular-nums leading-none">
					{place}
				</span>
				<div className="min-w-0 flex-1 text-sm">
					<PlayerCell player={player} showLevel={false} />
				</div>
				<span className="shrink-0 font-semibold text-sm tabular-nums">
					{cards.length === 1 ? "1 card" : `${cards.length} cards`}
				</span>
			</div>
			<ul className="flex flex-wrap gap-1 pl-8">
				{hunt.cards
					.filter(({ card }) => cards.includes(card))
					.map(({ card, image, name }) => (
						<li className="hunt-mini" key={card} title={name}>
							{/* biome-ignore lint/performance/noImgElement: the picture of the card above, small */}
							<img
								alt={name}
								decoding="async"
								height={400}
								loading="lazy"
								src={`/${image}`}
								width={320}
							/>
						</li>
					))}
			</ul>
		</li>
	);
}

/**
 * Who would win if the time was up now. `children` is what the viewer holds;
 * it stands on top, so their own place is there without a search.
 */
export function HuntStandings({
	children,
	footer,
	hunt,
	viewer,
}: {
	children: ReactNode;
	footer?: ReactNode;
	hunt: HuntView;
	/** Steam ID of who looks at the page. */
	viewer: string | null | undefined;
}) {
	const { standings } = hunt;
	const own = standings.findIndex(({ player }) => player.steamId === viewer);
	return (
		<section aria-labelledby="hunt-standings" className="space-y-4">
			<h2
				className="font-display font-extrabold text-2xl uppercase leading-none"
				id="hunt-standings"
			>
				Who is ahead
			</h2>
			<div className="space-y-4 rounded-2xl bg-card p-3">
				<div className="min-h-11 space-y-2 px-3 pt-2">
					{own < 0 ? null : (
						<p className="font-display font-extrabold text-xl leading-tight">
							{standingLine(own + 1, standings.length)}
						</p>
					)}
					{children}
				</div>
				{standings.length === 0 ? (
					<p className="px-3 text-pretty text-muted-foreground text-sm">
						{emptyStandings(hunt.found)}
					</p>
				) : (
					<ol className="space-y-1">
						{standings.map((standing, index) => (
							<Row
								hunt={hunt}
								key={standing.player.steamId}
								place={index + 1}
								standing={standing}
								you={index === own}
							/>
						))}
					</ol>
				)}
				<p className="px-3 pb-2 text-pretty text-muted-foreground text-xs">
					A card counts while it is in an inventory: found, traded or bought.
					Not while it is wrapped or for sale. Of two players with as many, the
					one who had them first is ahead.
				</p>
				{footer}
			</div>
		</section>
	);
}

"use client";

/**
 * The strip over the Fort Fortune scene: which map you build and how far it
 * is, your coins, your Ubers, your level and stars, and the two doors to who
 * hit you and the leaderboard. Display only.
 */
import { FORTUNE_LAST_MAP } from "@hype/contracts/fortune-catalog";

import { fortuneFxSrc, fortuneSymbolSrc } from "./fortune-art";
import { FortunePic } from "./fortune-board";
import { cssVars, useGain } from "./fortune-hooks";
import { FfNum, ffExact, ffShort } from "./fortune-number";

function Wallet({ coins }: { coins: number }) {
	const gained = useGain(coins);
	return (
		<p className="ff-hud-chip ff-wallet">
			<FortunePic
				className="ff-hud-icon"
				height={256}
				src={fortuneSymbolSrc("coin")}
				width={256}
			/>
			<span className="font-display font-extrabold tabular-nums">
				<span className="sr-only">Coins: </span>
				<FfNum value={coins} />
			</span>
			{gained.runs > 0 ? (
				<span
					aria-hidden="true"
					className="ff-float ff-float-wallet font-display font-extrabold tabular-nums"
					key={gained.runs}
				>
					+{ffShort(gained.gain)}
				</span>
			) : null}
		</p>
	);
}

function Ubers({ cap, count }: { cap: number; count: number }) {
	return (
		<p className="ff-hud-chip ff-ubers">
			<FortunePic
				className="ff-hud-icon"
				height={256}
				src={fortuneSymbolSrc("uber")}
				width={256}
			/>
			<span className="sr-only">
				{ffExact(count)} of {ffExact(cap)} Ubers, each blocks one attack
			</span>
			<span aria-hidden="true" className="ff-uber-pips">
				{Array.from({ length: cap }, (_, i) => i + 1).map((pip) => (
					<i data-on={pip <= count ? "" : undefined} key={pip} />
				))}
			</span>
		</p>
	);
}

export function FortuneHud({
	built,
	coins,
	level,
	mapId,
	mapIndex,
	mapName,
	maxBuilt,
	onBoard,
	onHits,
	shields,
	stars,
	unread,
}: {
	/** Stages built on this map. */
	built: number;
	coins: number;
	level: number;
	mapId: string;
	mapIndex: number;
	mapName: string;
	/** Stages this map has in all. */
	maxBuilt: number;
	onBoard: () => void;
	onHits: () => void;
	shields: { cap: number; count: number };
	stars: number;
	unread: number;
}) {
	const share = maxBuilt > 0 ? built / maxBuilt : 0;
	return (
		<header className="ff-hud" data-map={mapId}>
			<div className="ff-plate-name">
				<p className="ff-plate-kicker font-display font-extrabold uppercase tabular-nums">
					Map {mapIndex + 1} of {FORTUNE_LAST_MAP + 1}
				</p>
				<h2 className="ff-plate-title font-display font-extrabold uppercase">
					{mapName}
				</h2>
				<span
					aria-label={`${ffExact(built)} of ${ffExact(maxBuilt)} stages built`}
					className="ff-plate-bar"
					role="img"
					style={cssVars({ "--share": share })}
				>
					<span />
				</span>
			</div>
			<div className="ff-hud-stats">
				<Wallet coins={coins} />
				<Ubers cap={shields.cap} count={shields.count} />
				<p className="ff-hud-chip ff-level">
					<span className="ff-level-badge font-display font-extrabold tabular-nums">
						<span className="sr-only">Level </span>
						{level}
					</span>
					<span className="ff-level-stars font-display font-extrabold tabular-nums">
						<FfNum value={stars} />
						<span className="ff-level-word">
							{stars === 1 ? " star" : " stars"}
						</span>
					</span>
				</p>
			</div>
			<nav aria-label="Fort Fortune" className="ff-hud-doors">
				<button className="ff-door" onClick={onHits} type="button">
					<FortunePic
						className="ff-door-icon"
						height={176}
						src={fortuneFxSrc("sapper")}
						width={256}
					/>
					<span className="font-display font-extrabold uppercase">
						Who hit you
					</span>
					{unread > 0 ? (
						<span className="ff-badge font-display font-extrabold tabular-nums">
							<span className="sr-only">, </span>
							{unread}
							<span className="sr-only"> new</span>
						</span>
					) : null}
				</button>
				<button className="ff-door" onClick={onBoard} type="button">
					<FortunePic
						className="ff-door-icon"
						height={256}
						src={fortuneSymbolSrc("australium")}
						width={256}
					/>
					<span className="font-display font-extrabold uppercase">
						Leaderboard
					</span>
				</button>
			</nav>
		</header>
	);
}

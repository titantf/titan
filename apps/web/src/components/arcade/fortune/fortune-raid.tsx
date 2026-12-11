"use client";

/**
 * A raid, played over the scene's place: the target's map in shadow with four
 * supply crates on it; you open three, each pops its coins or a puff of dust.
 *
 * Display only. The page keeps the server's answers and passes them in.
 */
import "./fortune-raid.css";

import type {
	FortuneMapState,
	FortunePendingRaid,
} from "@hype/contracts/fortune";
import { cn } from "@hype/ui/lib/utils";

import {
	FORTUNE_CRATE_SRC,
	fortuneFxSrc,
	fortuneSymbolSrc,
} from "./fortune-art";
import { FortuneBoard, FortunePic } from "./fortune-board";
import { cssVars } from "./fortune-hooks";
import { MomentBar, MomentCard } from "./fortune-moments";
import { FfNum, ffCount, ffExact } from "./fortune-number";

/** One crate as the raid shows it. */
export interface FortuneRaidCrate {
	coins: number;
	/** Opened by you, or only shown at the end. */
	how: "opened" | "shown";
	spot: number;
}

const CRATE_X = [20, 40, 60, 80];

const crateState = (crate: FortuneRaidCrate | undefined, opening: boolean) => {
	if (crate) {
		return crate.coins > 0 ? "coins" : "empty";
	}
	return opening ? "opening" : "shut";
};

const crateLabel = (crate: FortuneRaidCrate | undefined, spot: number) => {
	if (!crate) {
		return `Open crate ${spot + 1}`;
	}
	const inside = crate.coins > 0 ? `${ffExact(crate.coins)} coins` : "empty";
	return `Crate ${spot + 1}: ${inside}`;
};

function CrateLoot({ coins }: { coins: number }) {
	return (
		<span
			aria-hidden="true"
			className="ff-crate-loot font-display font-extrabold tabular-nums"
		>
			{coins > 0 ? (
				<>
					<FortunePic
						className="ff-crate-coin"
						height={256}
						src={fortuneSymbolSrc("coin")}
						width={256}
					/>
					<FfNum prefix="+" value={coins} />
				</>
			) : (
				"Empty"
			)}
		</span>
	);
}

function RaidCrate({
	crate,
	disabled,
	onPick,
	opening,
	spot,
}: {
	crate: FortuneRaidCrate | undefined;
	disabled: boolean;
	onPick: (spot: number) => void;
	opening: boolean;
	spot: number;
}) {
	return (
		<li
			className="ff-crate"
			data-shown={crate?.how === "shown" ? "" : undefined}
			data-state={crateState(crate, opening)}
			style={cssVars({ "--x": CRATE_X[spot] ?? 50, "--i": spot })}
		>
			<button
				aria-label={crateLabel(crate, spot)}
				className="ff-crate-box"
				disabled={disabled || crate !== undefined}
				onClick={() => onPick(spot)}
				type="button"
			>
				<span className="ff-crate-shadow" />
				<FortunePic eager height={256} src={FORTUNE_CRATE_SRC} width={256} />
			</button>
			{crate ? <CrateLoot coins={crate.coins} /> : null}
			{crate?.how === "opened" && crate.coins === 0 ? (
				<span aria-hidden="true" className="ff-crate-puff" />
			) : null}
		</li>
	);
}

export function FortuneRaid({
	busy,
	className,
	crates,
	done,
	onDone,
	onPick,
	pending,
	picking,
	secondsLeft,
	targetMap,
	total,
}: {
	busy: boolean;
	className?: string;
	/** Crates opened so far, and at the end the rest. */
	crates: readonly FortuneRaidCrate[];
	done: boolean;
	onDone: () => void;
	onPick: (spot: number) => void;
	pending: FortunePendingRaid;
	/** The crate being opened now. */
	picking: number | null;
	secondsLeft: number;
	/** The target's map, once loaded, for the backdrop. */
	targetMap: FortuneMapState | null;
	total: number;
}) {
	const opened = crates.filter((crate) => crate.how === "opened").length;
	const picksLeft = Math.max(0, pending.picks - opened);
	const spots = Array.from({ length: pending.spots }, (_, spot) => spot);
	return (
		<section
			aria-label={`Raid ${pending.target.name}`}
			className={cn("ff-moment", className)}
			data-kind="raid"
		>
			<FortuneBoard
				className="ff-moment-board"
				eager
				mapId={targetMap?.mapId ?? pending.mapId}
				marks={targetMap?.landmarks ?? []}
			>
				<ul className="ff-crates">
					{spots.map((spot) => (
						<RaidCrate
							crate={crates.find((c) => c.spot === spot)}
							disabled={busy || done || picking !== null}
							key={spot}
							onPick={onPick}
							opening={picking === spot}
							spot={spot}
						/>
					))}
				</ul>
			</FortuneBoard>
			<MomentBar
				kicker={
					done ? (
						"The raid is over."
					) : (
						<>
							<FfNum suffix=" coins" value={pending.stashCoins} /> in their
							stash. Open {ffCount(picksLeft, "more crate")}.
						</>
					)
				}
				player={pending.target}
				seconds={done ? null : secondsLeft}
				title={`Raid ${pending.target.name}`}
				tone="raid"
			/>
			<span aria-hidden="true" className="ff-sapper">
				<FortunePic
					className="ff-sapper-img"
					eager
					height={176}
					src={fortuneFxSrc("sapper")}
					width={256}
				/>
			</span>
			<p
				aria-live="polite"
				className="ff-raid-total font-display font-extrabold tabular-nums"
				role="status"
			>
				<span className="ff-soft">Taken </span>
				<FfNum value={total} />
				<span className="sr-only"> coins</span>
			</p>
			{done ? (
				<MomentCard
					coins={total}
					detail={
						total > 0 ? (
							<>
								You took <FfNum suffix=" coins" value={total} /> from{" "}
								{pending.target.name}.
							</>
						) : (
							`${pending.target.name}'s crates were empty this time.`
						)
					}
					headline={total > 0 ? "Raid done" : "Nothing taken"}
					onDone={onDone}
					tone={total > 0 ? "good" : "bad"}
				/>
			) : null}
		</section>
	);
}

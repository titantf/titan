"use client";

/**
 * Fort Fortune's page body: the strip on top, the map you build, the slot
 * machine beside it (under it on a phone), and the attack and raid moments
 * over the map. Every number comes from the server's answers (see
 * ./use-fortune); this file only times what shows when.
 *
 * A spin's answer replaces the game in the cache at once, so the page keeps
 * showing the game as it was (`held`) until the reels have stopped and the
 * line has lit: only then do the new coins, spins and any attack or raid
 * appear. An attack's or a raid's answer likewise plays out over a copy of
 * the target (`moment`) until the player presses Continue.
 */
import "./fortune.css";

import type {
	FortuneBuildResult,
	FortuneLandmarkState,
	FortuneMapState,
	FortuneState,
} from "@hype/contracts/fortune";
import {
	FORTUNE_NAME,
	FORTUNE_RULES,
	type FortuneReels,
	fortuneMap,
	fortuneMapById,
} from "@hype/contracts/fortune-catalog";
import { useState } from "react";

import type { FarmQueryState } from "@/components/arcade/farm/farm-refetch";
import { PAGE_TOP_DESKTOP } from "@/components/site/page-header";
import { playTf2Sound } from "@/lib/tf2-sound-player";
import { fortuneSymbolSrc } from "./fortune-art";
import {
	FortuneBoard,
	type FortuneBoardMark,
	FortunePic,
} from "./fortune-board";
import { useReducedMotion } from "./fortune-hooks";
import { FortuneHud } from "./fortune-hud";
import { FortuneMachine, type FortuneMachineResult } from "./fortune-machine";
import { FortuneAttack, FortuneMapDone } from "./fortune-moments";
import { FortuneHomePin } from "./fortune-pin";
import { FortuneRaid } from "./fortune-raid";
import { clockSeconds, secondsUntil } from "./fortune-refetch";
import {
	FortuneBoardSheet,
	FortuneHitsSheet,
	FortunePaysSheet,
} from "./fortune-sheets";
import { startShuffle, stopShuffle, workSound } from "./fortune-sounds";
import {
	buildNote,
	checkInNote,
	countdown,
	spinNote,
	useFortuneActions,
	useFortunePlayer,
	useFortuneState,
	useSecondsSince,
} from "./use-fortune";
import { useFortuneMoment, useRefetchAtZero } from "./use-fortune-moment";

/**
 * The page's frame, as the farm's: flush on a phone, padded on a desktop.
 * `--tf-above` is what the padding takes from the window's height.
 */
const PAGE = `md:px-4 md:pb-4 md:[--tf-above:2rem] ${PAGE_TOP_DESKTOP}`;

/** The faces on the reels before the first spin. */
const REST_REELS: FortuneReels = ["coin", "rocket", "australium"];

/** The reels roll at least this long, so a fast answer still reads as a spin. */
const MIN_ROLL_MS = 900;
const CALM_ROLL_MS = 300;

type Sheet = "board" | "hits" | "pays";

interface MapDone {
	/** The finished map, kept on show under the banner. */
	map: FortuneMapState;
	mapName: string;
	nextName: string | null;
	reward: FortuneBuildResult["reward"];
	/** Stars for finishing it. */
	stars: number;
}

/** The bet to play: the one picked, or the largest one the spins still cover. */
function betToPlay(picked: number, bets: readonly number[], spins: number) {
	if (picked <= spins) {
		return picked;
	}
	const covered = bets.filter((bet) => bet <= spins);
	return covered.at(-1) ?? bets[0] ?? 1;
}

/** The finished map as it stood before the last build, with that landmark done. */
const finishedMap = (
	before: FortuneMapState,
	answer: FortuneBuildResult
): MapDone => {
	const finished = fortuneMap(
		answer.state.map.index - (answer.nextMapId ? 1 : 0)
	);
	return {
		map: {
			...before,
			landmarks: before.landmarks.map((l) =>
				l.id === answer.landmarkId
					? {
							...l,
							damaged: false,
							nextCostCoins: null,
							repairCostCoins: null,
							stage: answer.stage,
						}
					: l
			),
		},
		mapName: finished.name,
		nextName: answer.nextMapId
			? (fortuneMapById(answer.nextMapId)?.name ?? null)
			: null,
		reward: answer.reward,
		stars: answer.starsEarned,
	};
};

/** Why the SPIN button is shut, or null when it is not. */
const lockedLine = (
	kind: "attack" | "raid" | undefined,
	mapDone: MapDone | null
) => {
	if (kind === "attack") {
		return "Three rockets: play your attack first.";
	}
	if (kind === "raid") {
		return "Three knives: open the crates first.";
	}
	return mapDone ? `${mapDone.mapName} is finished.` : null;
};

/** The game as it was when a spin started, on show until the reels stop. */
interface HeldGame {
	/** Seconds since its answer came, at that moment. */
	elapsed: number;
	game: FortuneState;
}

/**
 * The spin countdowns and the one to the next UTC day, ticking from the last
 * answer. While a spin plays, they stand still and ask for nothing.
 */
function useFortuneClocks(
	view: FortuneState | undefined,
	held: HeldGame | null,
	elapsed: number,
	query: FarmQueryState
) {
	const gone = clockSeconds(held, elapsed);
	const nextSpin = view ? countdown(view.spins.nextInSeconds, gone) : null;
	const dayLeft = view
		? countdown(secondsUntil(view.checkIn.nextAt, view.serverTime), gone)
		: null;
	useRefetchAtZero(held ? null : nextSpin, query);
	useRefetchAtZero(held ? null : dayLeft, query);
	return {
		dayLeft,
		fullIn: view ? countdown(view.spins.fullInSeconds, gone) : 0,
		nextSpin,
	};
}

function Loading({ failed }: { failed: boolean }) {
	return (
		<div className={PAGE} data-page-flush="" data-shell-wide="">
			<div className="ff-root md:rounded-2xl">
				<div className="ff-wait">
					<FortunePic
						eager
						height={256}
						src={fortuneSymbolSrc("coin")}
						width={256}
					/>
					<p className="font-display font-extrabold uppercase">
						{failed ? "The game could not be loaded." : "Loading the game"}
					</p>
				</div>
			</div>
		</div>
	);
}

/**
 * The game. `initial` is the state the page fetched on the server; it is left
 * out in fixture mode, where the first answer comes from the fixture.
 */
export function FortuneGame({ initial }: { initial?: FortuneState }) {
	const query = useFortuneState(initial);
	const game = query.data;
	const actions = useFortuneActions();
	const elapsed = useSecondsSince(query.dataUpdatedAt);
	const reduced = useReducedMotion();

	const [picked, setPicked] = useState(1);
	const [held, setHeld] = useState<HeldGame | null>(null);
	const [rolling, setRolling] = useState(false);
	const [result, setResult] = useState<FortuneMachineResult | null>(null);
	const [faces, setFaces] = useState<FortuneReels>(REST_REELS);
	const [sheet, setSheet] = useState<Sheet | null>(null);
	const [freshHits, setFreshHits] = useState(0);
	const [mapDone, setMapDone] = useState<MapDone | null>(null);
	const [working, setWorking] = useState<string | null>(null);
	const [said, setSaid] = useState<string | null>(null);

	const view = held?.game ?? game;
	const {
		end: endMoment,
		moment,
		onAim,
		onPick,
		onSwitch,
		secondsLeft: momentLeft,
	} = useFortuneMoment({
		actions,
		held: held !== null,
		live: game?.pending ?? null,
		query,
		reduced,
	});
	const { dayLeft, fullIn, nextSpin } = useFortuneClocks(
		view,
		held,
		elapsed,
		query
	);

	const raidTarget = useFortunePlayer(
		moment?.kind === "raid" ? moment.pending.target.steamId : null
	);

	if (!(game && view)) {
		return <Loading failed={query.isError} />;
	}

	const anyPending = Object.values(actions).some((action) => action.isPending);
	const busy = rolling || anyPending;
	const bet = betToPlay(picked, view.bets, view.spins.count);
	const shownMap = mapDone?.map ?? view.map;
	const catalogMap =
		fortuneMapById(shownMap.mapId) ?? fortuneMap(shownMap.index);
	const built = shownMap.landmarks.reduce((sum, mark) => sum + mark.stage, 0);
	const maxBuilt = shownMap.landmarks.reduce(
		(sum, mark) => sum + mark.maxStage,
		0
	);

	const onSpin = () => {
		const started = Date.now();
		setHeld({ elapsed, game });
		setRolling(true);
		setSaid(null);
		startShuffle(reduced);
		actions.spin.mutate(bet, {
			onError: () => {
				stopShuffle();
				setHeld(null);
				setRolling(false);
			},
			onSuccess: (answer) => {
				const wait = Math.max(
					0,
					(reduced ? CALM_ROLL_MS : MIN_ROLL_MS) - (Date.now() - started)
				);
				window.setTimeout(
					() =>
						setResult({
							coins: answer.coins,
							key: answer.spinId,
							note: spinNote(answer),
							outcome: answer.outcome,
							paylines: answer.paylines,
							reels: answer.reels,
						}),
					wait
				);
			},
		});
	};

	const onSettled = () => {
		if (result) {
			setFaces(result.reels);
		}
		setHeld(null);
		setRolling(false);
	};

	const onWork = (mark: FortuneLandmarkState) => {
		const before = view.map;
		const action =
			mark.repairCostCoins === null ? actions.build : actions.repair;
		setWorking(mark.id);
		action.mutate(mark.id, {
			onSettled: () => setWorking(null),
			onSuccess: (answer) => {
				playTf2Sound(workSound(answer, mark.repairCostCoins !== null));
				// The map-finished card says the rest itself.
				setSaid(
					answer.mapComplete
						? null
						: buildNote(answer, mark.repairCostCoins !== null)
				);
				if (answer.mapComplete) {
					setMapDone(finishedMap(before, answer));
				}
			},
		});
	};

	const openHits = () => {
		setFreshHits(view.hits.unread);
		setSheet("hits");
		if (view.hits.unread > 0) {
			actions.readHits.mutate(undefined);
		}
	};
	const closeSheet = (open: boolean) => {
		if (!open) {
			setSheet(null);
		}
	};

	const pin = (mark: FortuneBoardMark, name: string) => {
		const state = view.map.landmarks.find((l) => l.id === mark.id);
		if (!state || mapDone) {
			return null;
		}
		return (
			<FortuneHomePin
				coins={view.coins}
				disabled={busy || moment !== null}
				mark={mark}
				name={name}
				onWork={onWork}
				state={state}
				working={working === mark.id}
			/>
		);
	};

	const locked = lockedLine(moment?.kind, mapDone);

	return (
		<div className={PAGE} data-page-flush="" data-shell-wide="">
			<div className="ff-root md:rounded-2xl" data-map={shownMap.mapId}>
				<h1 className="sr-only">{FORTUNE_NAME}</h1>
				<div className="ff-scene">
					<FortuneHud
						built={built}
						coins={view.coins}
						level={view.level}
						mapId={shownMap.mapId}
						mapIndex={shownMap.index}
						mapName={catalogMap.name}
						maxBuilt={maxBuilt}
						onBoard={() => setSheet("board")}
						onHits={openHits}
						shields={view.shields}
						stars={view.stars}
						unread={view.hits.unread}
					/>
					<div className="ff-stage">
						<FortuneBoard
							className="ff-home"
							eager
							mapId={shownMap.mapId}
							marks={shownMap.landmarks}
							pin={pin}
						/>
						{moment?.kind === "attack" ? (
							<FortuneAttack
								aimed={moment.aimed}
								busy={busy}
								key={moment.since}
								onAim={onAim}
								onDone={endMoment}
								onSwitch={onSwitch}
								pending={moment.pending}
								reduced={reduced}
								result={moment.result}
								secondsLeft={momentLeft ?? 0}
								switching={
									actions.attackTarget.isPending
										? actions.attackTarget.variables
										: null
								}
							/>
						) : null}
						{moment?.kind === "raid" ? (
							<FortuneRaid
								busy={busy}
								crates={moment.crates}
								done={moment.done}
								onDone={endMoment}
								onPick={onPick}
								pending={moment.pending}
								picking={moment.picking}
								secondsLeft={momentLeft ?? 0}
								targetMap={raidTarget.data?.map ?? null}
								total={moment.total}
							/>
						) : null}
						{mapDone ? (
							<FortuneMapDone
								mapName={mapDone.mapName}
								nextName={mapDone.nextName}
								onDone={() => setMapDone(null)}
								reward={mapDone.reward}
								stars={mapDone.stars}
							/>
						) : null}
					</div>
					<FortuneMachine
						bet={bet}
						bets={view.bets}
						bonusCap={FORTUNE_RULES.bonusCap}
						busy={busy}
						checkIn={{
							done: view.checkIn.done,
							nextInSeconds: dayLeft ?? 0,
							pending: actions.checkIn.isPending,
							spins: view.checkIn.spins,
						}}
						className="ff-side scroll-fade-y"
						goal={{ ...view.goal, nextInSeconds: dayLeft ?? 0 }}
						locked={locked}
						onBet={setPicked}
						onCheckIn={() =>
							actions.checkIn.mutate(undefined, {
								onSuccess: (answer) => {
									playTf2Sound("bonus-spins");
									setSaid(checkInNote(answer));
								},
							})
						}
						onPays={() => setSheet("pays")}
						onSettled={onSettled}
						onSpin={onSpin}
						reduced={reduced}
						reels={faces}
						result={result}
						said={said}
						spinning={rolling}
						spins={{
							cap: view.spins.cap,
							count: view.spins.count,
							fullInSeconds: fullIn,
							nextInSeconds: nextSpin,
						}}
					/>
				</div>
			</div>
			<FortuneHitsSheet
				fresh={freshHits}
				hits={view.hits.items}
				onOpenChange={closeSheet}
				open={sheet === "hits"}
			/>
			<FortuneBoardSheet onOpenChange={closeSheet} open={sheet === "board"} />
			<FortunePaysSheet
				attackStars={view.attackStars}
				bet={bet}
				mapIndex={view.map.index}
				onOpenChange={closeSheet}
				open={sheet === "pays"}
			/>
		</div>
	);
}

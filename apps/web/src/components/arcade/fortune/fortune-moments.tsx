"use client";

/**
 * The big moments of Fort Fortune, each played over the scene's place:
 *
 * - an attack: the target's map with a red sight on every landmark that
 *   stands; a shot flies to the one you pick and blows it up, or their Uber
 *   dome takes it;
 * - a raid (./fortune-raid, which uses this file's bar and card);
 * - a map finished: a banner with the reward and the next map.
 *
 * Display only. The page keeps the server's answers and passes them in; what
 * shows here (the coins, the stage after a hit) is what the server said.
 */
import "./fortune-moments.css";

import type {
	FortuneAttackResult,
	FortuneBuildResult,
	FortunePendingAttack,
	FortunePlayer,
} from "@hype/contracts/fortune";
import { fortuneMapById } from "@hype/contracts/fortune-catalog";
import { Spinner } from "@hype/ui/components/spinner";
import { cn } from "@hype/ui/lib/utils";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { CurrencyAmount } from "@/components/core/currency-amount";
import { Credits } from "@/components/core/num";
import { playTf2Sound } from "@/lib/tf2-sound-player";
import { fortuneSceneArt, fortuneSymbolSrc } from "./fortune-art";
import { damageLine } from "./fortune-attack-view";
import {
	FortuneBoard,
	type FortuneBoardMark,
	type FortuneMarkFx,
	FortunePic,
	FortunePips,
} from "./fortune-board";
import { StarGain } from "./fortune-goal";
import { clock, cssVars, spokenClock, useAfter } from "./fortune-hooks";
import { FfNum, ffExact } from "./fortune-number";

/** A player's Steam picture, or their first letter on a plate. */
export function FortuneFace({
	className,
	player,
}: {
	className?: string;
	player: FortunePlayer;
}) {
	return (
		<span aria-hidden="true" className={cn("ff-face-pic", className)}>
			{player.avatarUrl ? (
				<FortunePic height={64} src={player.avatarUrl} width={64} />
			) : (
				<span className="font-display font-extrabold uppercase">
					{[...player.name][0]}
				</span>
			)}
		</span>
	);
}

/** A ref that moves the focus to its button when it first shows. */
function useFocusOnShow() {
	const ref = useRef<HTMLButtonElement>(null);
	useEffect(() => {
		ref.current?.focus({ preventScroll: true });
	}, []);
	return ref;
}

function Timer({ seconds }: { seconds: number }) {
	return (
		<p
			className="ff-timer font-display font-extrabold tabular-nums"
			data-low={seconds < 60 ? "" : undefined}
		>
			<span className="sr-only">Time left: {spokenClock(seconds)}</span>
			<span aria-hidden="true">{clock(seconds)}</span>
		</p>
	);
}

export function MomentBar({
	kicker,
	player,
	seconds,
	title,
	tone,
}: {
	kicker: ReactNode;
	player: FortunePlayer;
	seconds: number | null;
	title: string;
	tone: "attack" | "raid";
}) {
	return (
		<div className="ff-moment-bar" data-tone={tone}>
			<FortuneFace player={player} />
			<div className="ff-moment-who">
				<h2 className="font-display font-extrabold uppercase">{title}</h2>
				<p>{kicker}</p>
			</div>
			{seconds === null ? null : <Timer seconds={seconds} />}
		</div>
	);
}

export function MomentCard({
	coins,
	detail,
	headline,
	onDone,
	stars = 0,
	tone,
}: {
	coins: number;
	detail: ReactNode;
	headline: string;
	onDone: () => void;
	/** Stars it gave; nothing shows for none. */
	stars?: number;
	tone: "bad" | "good";
}) {
	const focus = useFocusOnShow();
	return (
		<div className="ff-moment-card" data-tone={tone} role="status">
			<p className="ff-card-head font-display font-extrabold uppercase">
				{headline}
			</p>
			<p className="ff-card-coins font-display font-extrabold tabular-nums">
				<FortunePic height={256} src={fortuneSymbolSrc("coin")} width={256} />+
				<FfNum value={coins} />
			</p>
			{stars > 0 ? <StarGain stars={stars} /> : null}
			<p className="ff-card-detail">{detail}</p>
			<button
				className="ff-continue font-display font-extrabold uppercase"
				onClick={onDone}
				ref={focus}
				type="button"
			>
				Continue
			</button>
		</div>
	);
}

/* --------------------------------- attack -------------------------------- */

const FLY_MS = 760;
const CALM_FLY_MS = 200;

/** The angle of a shot from the bottom middle of the scene to (x, y). */
const shotAngle = (x: number, y: number) =>
	(Math.atan2((y - 112) * 0.76, x - 50) * 180) / Math.PI;

/** How long the shot flies before it lands, or null while nothing is aimed. */
const flyTime = (aimed: string | null, reduced: boolean) => {
	if (!aimed) {
		return null;
	}
	return reduced ? CALM_FLY_MS : FLY_MS;
};

function AttackPin({
	attackable,
	busy,
	mark,
	name,
	onAim,
}: {
	attackable: boolean;
	busy: boolean;
	mark: FortuneBoardMark;
	name: string;
	onAim: (landmarkId: string) => void;
}) {
	return (
		<div className="ff-pin">
			{attackable ? (
				<button
					aria-label={`Attack ${name}`}
					className="ff-aim"
					disabled={busy}
					onClick={() => onAim(mark.id)}
					type="button"
				/>
			) : null}
			<span className="ff-tag" data-off={attackable ? undefined : ""}>
				<span className="ff-tag-name font-display font-extrabold uppercase">
					{name}
				</span>
				{attackable ? (
					<FortunePips mark={mark} />
				) : (
					<span className="ff-tag-note">Nothing built</span>
				)}
			</span>
		</div>
	);
}

function AttackSwitch({
	busy,
	onSwitch,
	players,
	switching,
}: {
	busy: boolean;
	onSwitch: (steamId: string) => void;
	players: FortunePendingAttack["canSwitch"];
	/** The player being switched to now. */
	switching: string | null;
}) {
	return (
		<div className="ff-switch">
			<p className="font-display font-extrabold uppercase">Or hit</p>
			<ul className="scroll-fade-x">
				{players.map((player) => (
					<li key={player.steamId}>
						<button
							aria-busy={switching === player.steamId}
							className="ff-switch-chip"
							disabled={busy}
							onClick={() => onSwitch(player.steamId)}
							type="button"
						>
							{switching === player.steamId ? (
								<Spinner className="size-6" />
							) : (
								<FortuneFace player={player} />
							)}
							<span className="font-display font-extrabold">{player.name}</span>
						</button>
					</li>
				))}
			</ul>
		</div>
	);
}

/** What is left of the target's Ubers after one blocked the shot. */
const ubersLeftLine = (left: number | null) => {
	if (left === null) {
		return "";
	}
	if (left === 0) {
		return " That was their last one.";
	}
	return ` They have ${left} more.`;
};

function AttackHitCard({
	aimedName,
	hit,
	onDone,
	stageBefore,
}: {
	aimedName: string;
	hit: FortuneAttackResult;
	onDone: () => void;
	/** The landmark's stage when the rocket was fired. */
	stageBefore: number;
}) {
	return (
		<MomentCard
			coins={hit.coinsWon}
			detail={
				hit.blocked
					? `${hit.target.name}'s Uber took the hit on ${aimedName}.${ubersLeftLine(hit.shieldsLeft)}`
					: damageLine(hit, aimedName, stageBefore)
			}
			headline={hit.blocked ? "Uber blocked it" : "Direct hit"}
			onDone={onDone}
			stars={hit.starsEarned}
			tone={hit.blocked ? "bad" : "good"}
		/>
	);
}

const hitFx = (hit: FortuneAttackResult | null): FortuneMarkFx | null =>
	hit
		? {
				kind: hit.blocked ? "blocked" : "boom",
				landmarkId: hit.landmarkId,
				runs: 1,
			}
		: null;

export function FortuneAttack({
	aimed,
	busy,
	className,
	onAim,
	onDone,
	onSwitch,
	pending,
	reduced,
	result,
	secondsLeft,
	switching,
}: {
	/** The landmark the shot flies to, once picked. */
	aimed: string | null;
	busy: boolean;
	className?: string;
	onAim: (landmarkId: string) => void;
	onDone: () => void;
	onSwitch: (steamId: string) => void;
	pending: FortunePendingAttack;
	reduced: boolean;
	result: FortuneAttackResult | null;
	secondsLeft: number;
	/** The player being switched to now. */
	switching: string | null;
}) {
	const map = fortuneMapById(pending.map.mapId);
	const [landed, setLanded] = useState<string | null>(null);
	useAfter(aimed, flyTime(aimed, reduced), () => setLanded(aimed));
	const hit = result && landed === result.landmarkId ? result : null;
	const fx = hitFx(hit);
	const impact = fx?.kind;
	useEffect(() => {
		if (impact) {
			playTf2Sound(impact === "blocked" ? "shield-break" : "explosion");
		}
	}, [impact]);
	const marks: FortuneBoardMark[] = pending.map.landmarks.map((mark) =>
		hit && mark.id === hit.landmarkId
			? { ...mark, damaged: hit.damagedAfter, stage: hit.stageAfter }
			: mark
	);
	const spot = aimed
		? fortuneSceneArt(pending.map.mapId)?.pieces[aimed]
		: undefined;
	const aimedName =
		(aimed && map?.landmarks.find((l) => l.id === aimed)?.name) ||
		"the landmark";

	const pin = (mark: FortuneBoardMark, name: string) =>
		aimed ? null : (
			<AttackPin
				attackable={
					pending.map.landmarks.find((l) => l.id === mark.id)?.attackable ??
					false
				}
				busy={busy}
				mark={mark}
				name={name}
				onAim={onAim}
			/>
		);

	return (
		<section
			aria-label={`Attack ${pending.target.name}`}
			className={cn("ff-moment", className)}
			data-kind="attack"
		>
			<FortuneBoard
				className="ff-moment-board"
				eager
				fx={fx}
				mapId={pending.map.mapId}
				marks={marks}
				pin={pin}
			>
				{spot && !hit ? (
					<span
						aria-hidden="true"
						className="ff-shot"
						data-calm={reduced ? "" : undefined}
						style={cssVars({
							"--angle": `${shotAngle(spot.x, spot.y)}deg`,
							"--x": spot.x,
							"--y": spot.y,
						})}
					/>
				) : null}
			</FortuneBoard>
			<MomentBar
				kicker={`Level ${ffExact(pending.target.level)}, building ${map?.name ?? "their map"}. Pick a landmark to hit.`}
				player={pending.target}
				seconds={result ? null : secondsLeft}
				title={`Attack ${pending.target.name}`}
				tone="attack"
			/>
			{aimed || pending.canSwitch.length === 0 ? null : (
				<AttackSwitch
					busy={busy}
					onSwitch={onSwitch}
					players={pending.canSwitch}
					switching={switching}
				/>
			)}
			{hit ? (
				<AttackHitCard
					aimedName={aimedName}
					hit={hit}
					onDone={onDone}
					stageBefore={
						pending.map.landmarks.find((l) => l.id === hit.landmarkId)?.stage ??
						hit.stageAfter
					}
				/>
			) : null}
		</section>
	);
}

/* ------------------------------ map finished ----------------------------- */

export function FortuneMapDone({
	mapName,
	nextName,
	onDone,
	reward,
	stars,
}: {
	mapName: string;
	nextName: string | null;
	onDone: () => void;
	/** Null when the last map is finished again: nothing is paid twice. */
	reward: FortuneBuildResult["reward"];
	stars: number;
}) {
	const focus = useFocusOnShow();
	return (
		<div className="ff-done" role="status">
			<div className="ff-done-card">
				<p className="ff-done-kicker font-display font-extrabold uppercase">
					Map finished
				</p>
				<p className="ff-done-title font-display font-extrabold uppercase">
					{mapName}
				</p>
				{reward ? (
					<p className="ff-done-pay font-display font-extrabold tabular-nums">
						<span className="ff-done-xp">
							<CurrencyAmount amount={reward.xp} currency="xp" sign="+" />
						</span>
						{reward.creditsCents > 0 ? (
							<span className="ff-done-credits inline-flex items-center gap-1.5">
								<Credits cents={reward.creditsCents} sign="+" />
							</span>
						) : null}
						{stars > 0 ? <StarGain stars={stars} /> : null}
					</p>
				) : null}
				{reward && reward.cappedCents > 0 ? (
					<p className="ff-done-capped">
						This week's credit limit held back{" "}
						<CurrencyAmount amount={reward.cappedCents} currency="credits" />.
						Your XP is paid in full.
					</p>
				) : null}
				<p className="ff-card-detail">
					{nextName
						? `Next map: ${nextName}.`
						: "Every map is built. Keep it standing."}
				</p>
				<button
					className="ff-continue font-display font-extrabold uppercase"
					onClick={onDone}
					ref={focus}
					type="button"
				>
					{nextName ? `On to ${nextName}` : "Continue"}
				</button>
			</div>
		</div>
	);
}

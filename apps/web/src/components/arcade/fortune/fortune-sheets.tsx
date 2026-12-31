"use client";

/**
 * Fort Fortune's sheets, printed like the machine: a red header over dark
 * wood, rows stepping from one fill to the next. Who hit you, the
 * leaderboard (with a look at anyone's map) and what the machine pays.
 * Display only; the leaderboard and a player's map load through the game's
 * own queries.
 */
import "./fortune-sheets.css";

import type { FortuneHit, FortuneState } from "@hype/contracts/fortune";
import {
	FORTUNE_RULES,
	FORTUNE_SYMBOL_NAMES,
	type FortuneSymbol,
	fortuneMapById,
} from "@hype/contracts/fortune-catalog";
import { fortuneCoins } from "@hype/contracts/fortune-rules";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogClose,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { XIcon } from "lucide-react";
import { type ReactNode, useState } from "react";

import { RelativeTime } from "@/components/site/relative-time";
import { fortuneSymbolSrc } from "./fortune-art";
import { FortuneBoard, FortunePic, FortunePips } from "./fortune-board";
import { FortuneFace } from "./fortune-moments";
import { FfNum, ffCount, ffExact, ffShort } from "./fortune-number";
import { uberPays } from "./fortune-pays";
import { useFortuneLeaderboard, useFortunePlayer } from "./use-fortune";

export interface FortuneSheetProps {
	onOpenChange: (open: boolean) => void;
	open: boolean;
}

function FortuneSheet({
	children,
	lead,
	onOpenChange,
	open,
	title,
}: FortuneSheetProps & {
	children: ReactNode;
	lead: ReactNode;
	title: string;
}) {
	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent
				className="ff-sheet flex flex-col gap-0 overflow-hidden p-0 sm:max-w-xl"
				showCloseButton={false}
			>
				<DialogHeader className="ff-sheet-head gap-1.5 py-4 pr-14 pl-5">
					<DialogTitle className="font-display font-extrabold text-2xl uppercase leading-none">
						{title}
					</DialogTitle>
					<DialogDescription className="text-[13px] text-inherit opacity-90">
						{lead}
					</DialogDescription>
				</DialogHeader>
				<DialogClose
					render={
						<Button
							className="absolute top-3 right-3 text-[#fbeecb] hover:bg-white/15 hover:text-[#fbeecb]"
							size="icon-sm"
							variant="ghost"
						/>
					}
				>
					<XIcon />
					<span className="sr-only">Close</span>
				</DialogClose>
				<div className="max-h-[min(70dvh,36rem)] overflow-y-auto overscroll-contain">
					{children}
				</div>
			</DialogContent>
		</Dialog>
	);
}

const landmarkName = (mapId: string, landmarkId: string) =>
	fortuneMapById(mapId)?.landmarks.find((l) => l.id === landmarkId)?.name ??
	"a landmark";

function hitText(hit: FortuneHit): ReactNode {
	if (hit.kind === "raid") {
		return (
			<>
				raided you and took <FfNum suffix=" coins" value={hit.coinsLost} />
			</>
		);
	}
	const where = hit.landmarkId
		? landmarkName(hit.mapId, hit.landmarkId)
		: "your map";
	return hit.blocked
		? `attacked ${where}. Your Uber blocked it.`
		: `attacked ${where}`;
}

function hitSymbol(hit: FortuneHit): FortuneSymbol {
	if (hit.blocked) {
		return "uber";
	}
	return hit.kind === "raid" ? "knife" : "rocket";
}

/** Who hit you, newest first. `fresh` is how many were new on opening. */
export function FortuneHitsSheet({
	fresh,
	hits,
	onOpenChange,
	open,
}: FortuneSheetProps & { fresh: number; hits: readonly FortuneHit[] }) {
	return (
		<FortuneSheet
			lead={
				fresh > 0
					? `${ffCount(fresh, "new hit")} since you last looked. Anyone marked for revenge can be picked on your next attack.`
					: "Attacks and raids on your map. Anyone marked for revenge can be picked on your next attack."
			}
			onOpenChange={onOpenChange}
			open={open}
			title="Who hit you"
		>
			{hits.length === 0 ? (
				<p className="ff-sheet-empty">Nobody has hit you yet.</p>
			) : (
				<ul>
					{hits.map((hit, i) => (
						<li
							className="ff-sheet-row"
							data-new={i < fresh ? "" : undefined}
							key={hit.id}
						>
							<span
								className="ff-hit-mark"
								data-kind={hit.blocked ? "blocked" : hit.kind}
							>
								<FortunePic
									height={256}
									src={fortuneSymbolSrc(hitSymbol(hit))}
									width={256}
								/>
							</span>
							<FortuneFace player={hit.by} />
							<p className="ff-row-text">
								<span className="font-display font-extrabold">
									{hit.by.name}
								</span>{" "}
								{hitText(hit)}{" "}
								<RelativeTime className="ff-sheet-soft" date={hit.at} />
							</p>
							{hit.canRevenge ? (
								<span className="ff-revenge font-display font-extrabold uppercase">
									Revenge
								</span>
							) : null}
						</li>
					))}
				</ul>
			)}
		</FortuneSheet>
	);
}

/** A list or a map that was not read, and the way to ask for it again. */
function NotLoaded({ onRetry, what }: { onRetry: () => void; what: string }) {
	return (
		<div className="ff-sheet-empty" role="alert">
			<p>{what} could not be loaded.</p>
			<button
				className="ff-peek-button font-display font-extrabold uppercase"
				onClick={onRetry}
				type="button"
			>
				Try again
			</button>
		</div>
	);
}

function PlayerMap({ steamId }: { steamId: string }) {
	const { data, isLoadingError, refetch } = useFortunePlayer(steamId);
	if (isLoadingError) {
		return <NotLoaded onRetry={() => refetch()} what="This map" />;
	}
	if (!data) {
		return <p className="ff-sheet-empty">Loading the map.</p>;
	}
	const name = fortuneMapById(data.map.mapId)?.name ?? "their map";
	return (
		<div className="ff-peek">
			<FortuneBoard
				className="ff-peek-board"
				mapId={data.map.mapId}
				marks={data.map.landmarks}
				pin={(mark, markName) => (
					<div className="ff-pin">
						<span className="ff-tag">
							<span className="ff-tag-name font-display font-extrabold uppercase">
								{markName}
							</span>
							<FortunePips mark={mark} />
						</span>
					</div>
				)}
			/>
			<p className="ff-peek-note">
				{data.player.name} is building {name}, level {data.player.level}.
			</p>
		</div>
	);
}

const STAR_SOURCES =
	"Stars come from building, finished maps, attacks that land and the daily goal.";

export function FortuneBoardSheet({ onOpenChange, open }: FortuneSheetProps) {
	const { data, isLoadingError, refetch } = useFortuneLeaderboard(open);
	const [viewing, setViewing] = useState<string | null>(null);
	let lead: ReactNode = STAR_SOURCES;
	if (data?.me) {
		lead = (
			<>
				You are number <FfNum value={data.me.rank} /> with{" "}
				<FfNum
					suffix={data.me.stars === 1 ? " star" : " stars"}
					value={data.me.stars}
				/>
				. {STAR_SOURCES}
			</>
		);
	}
	return (
		<FortuneSheet
			lead={lead}
			onOpenChange={onOpenChange}
			open={open}
			title="Leaderboard"
		>
			{isLoadingError ? (
				<NotLoaded onRetry={() => refetch()} what="The leaderboard" />
			) : null}
			{data || isLoadingError ? null : (
				<p className="ff-sheet-empty">Loading the leaderboard.</p>
			)}
			<ol>
				{data?.rows.map((row) => {
					const shown = viewing === row.player.steamId;
					return (
						<li
							className="ff-sheet-row ff-rank-row"
							data-top={row.rank <= 3 ? row.rank : undefined}
							key={row.player.steamId}
						>
							<span className="ff-rank font-display font-extrabold tabular-nums">
								{row.rank}
							</span>
							<FortuneFace player={row.player} />
							<p className="ff-row-text">
								<span className="font-display font-extrabold">
									{row.player.name}
								</span>
								<span className="ff-sheet-soft">
									{" "}
									Level {ffExact(row.player.level)},{" "}
									{fortuneMapById(row.mapId)?.name ?? "a map"}
								</span>
							</p>
							<span className="ff-stars font-display font-extrabold tabular-nums">
								<FfNum value={row.stars} />
								<span className="sr-only"> stars</span>
							</span>
							<button
								aria-expanded={shown}
								className="ff-peek-button font-display font-extrabold uppercase"
								onClick={() => setViewing(shown ? null : row.player.steamId)}
								type="button"
							>
								{shown ? "Hide" : "Map"}
								<span className="sr-only"> of {row.player.name}</span>
							</button>
							{shown ? <PlayerMap steamId={row.player.steamId} /> : null}
						</li>
					);
				})}
			</ol>
		</FortuneSheet>
	);
}

function Faces({ faces }: { faces: readonly (FortuneSymbol | null)[] }) {
	return (
		<span className="ff-pay-faces">
			{faces.map((face, i) => (
				// Three slots in a row; a slot's place is its identity.
				// biome-ignore lint/suspicious/noArrayIndexKey: see above
				<span className="ff-pay-face" data-any={face ? undefined : ""} key={i}>
					{face ? (
						<FortunePic height={256} src={fortuneSymbolSrc(face)} width={256} />
					) : null}
				</span>
			))}
		</span>
	);
}

/** Every way to earn stars, and how far today's attack stars are. */
function StarRows({
	attackStars,
}: {
	attackStars: FortuneState["attackStars"];
}) {
	const rows = [
		{ how: "Build a stage of a landmark.", stars: 1 },
		{ how: "Finish a map.", stars: FORTUNE_RULES.mapFinishStars },
		{
			how: `Reach the daily goal: use ${FORTUNE_RULES.dailyGoalSpins} spins in one day. A new day starts at midnight UTC.`,
			stars: FORTUNE_RULES.dailyGoalStars,
		},
		{
			how: `Land an attack. At most ${attackStars.cap} stars a day (${attackStars.count} so far today), and one a week for each player you hit. An attack stopped by an Uber gives none.`,
			stars: FORTUNE_RULES.attackStars,
		},
	];
	return (
		<section aria-labelledby="ff-how-stars">
			<h3
				className="ff-sheet-title font-display font-extrabold uppercase"
				id="ff-how-stars"
			>
				How to earn stars
			</h3>
			<ul>
				{rows.map(({ how, stars }) => (
					<li className="ff-sheet-row" key={how}>
						<span className="ff-stars ff-stars-given font-display font-extrabold tabular-nums">
							+{stars}
							<span className="sr-only">
								{stars === 1 ? " star" : " stars"}
							</span>
						</span>
						<p className="ff-row-text">{how}</p>
					</li>
				))}
			</ul>
			<p className="ff-sheet-note">
				Stars set your place on the leaderboard. You never lose one.
			</p>
		</section>
	);
}

/** What each line pays at this map and bet, and what gives stars. */
export function FortunePaysSheet({
	attackStars,
	bet,
	mapIndex,
	onOpenChange,
	open,
}: FortuneSheetProps & {
	attackStars: FortuneState["attackStars"];
	bet: number;
	mapIndex: number;
}) {
	const coins = (base: number) => ffShort(fortuneCoins(base, mapIndex, bet));
	const minutes = FORTUNE_RULES.pendingMs / 60_000;
	const rows: { faces: (FortuneSymbol | null)[]; pays: string }[] = [
		{
			faces: ["australium", "australium", "australium"],
			pays: `${coins(FORTUNE_RULES.australiumLineCoins[3])} coins`,
		},
		{
			faces: ["coin", "coin", "coin"],
			pays: `${coins(FORTUNE_RULES.coinLineCoins[3])} coins`,
		},
		{
			faces: ["rocket", "rocket", "rocket"],
			pays: `Attack a player's landmark. Pick it within ${minutes} minutes: after that, or when nothing is left to hit, you get ${coins(FORTUNE_RULES.attackBlockedCoins)} coins instead`,
		},
		{
			faces: ["knife", "knife", "knife"],
			pays: `Raid a player's coins. After ${minutes} minutes the raid ends with the crates you opened`,
		},
		{
			faces: ["uber", "uber", "uber"],
			pays: uberPays(mapIndex, bet),
		},
		{
			faces: ["sandvich", "sandvich", "sandvich"],
			pays: ffCount(FORTUNE_RULES.sandvichSpins * bet, "bonus spin"),
		},
		{
			faces: ["australium", "australium", null],
			pays: `${coins(FORTUNE_RULES.australiumLineCoins[2])} coins`,
		},
		{
			faces: ["australium", null, null],
			pays: `${coins(FORTUNE_RULES.australiumLineCoins[1])} coins`,
		},
		{
			faces: ["coin", "coin", null],
			pays: `${coins(FORTUNE_RULES.coinLineCoins[2])} coins`,
		},
		{
			faces: ["coin", null, null],
			pays: `${coins(FORTUNE_RULES.coinLineCoins[1])} coins`,
		},
	];
	return (
		<FortuneSheet
			lead={`At bet x${bet} on this map. Coins and bars anywhere on the line add up; three of a kind plays its action. Spins are never sold and wins are game coins only.`}
			onOpenChange={onOpenChange}
			open={open}
			title="What pays"
		>
			<ul>
				{rows.map((row) => (
					<li className="ff-sheet-row" key={row.faces.join("-")}>
						<Faces faces={row.faces} />
						<p className="ff-row-text">
							<span className="sr-only">
								{row.faces
									.map((face) => (face ? FORTUNE_SYMBOL_NAMES[face] : "any"))
									.join(", ")}
								:{" "}
							</span>
							{row.pays}
						</p>
					</li>
				))}
			</ul>
			<StarRows attackStars={attackStars} />
		</FortuneSheet>
	);
}

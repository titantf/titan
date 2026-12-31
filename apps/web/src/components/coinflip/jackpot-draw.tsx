"use client";

import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import {
	type CSSProperties,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";

import { ClassSilhouette } from "@/components/core/class-avatar";
import { ConfettiBurst } from "@/components/core/micro/confetti-burst";
import { AvatarFire } from "@/components/streaks/avatar-fire";
import { prefersReducedMotion } from "@/lib/a11y";
import { avatarAt } from "@/lib/avatar";
import { playSfx } from "@/lib/sfx";
import { playTf2Sound, warmTf2Sounds } from "@/lib/tf2-sound-player";
import { PlayerChip } from "./bits";
import {
	type DrawnRound,
	type DrawStrip,
	drawStrip,
	shadeAt,
} from "./jackpot-lib";
import { StakeAmount } from "./stake-amount";
import type { PlayerCard } from "./types";
import "@/arcade.css";

/** Length of the run-down (`pot-land` in arcade.css). */
const LAND_MS = 5200;
const AVATAR_SIZE_PX = 44;

function stillPage() {
	return (
		prefersReducedMotion() ||
		document.documentElement.hasAttribute("data-quiet")
	);
}

type Phase = "gliding" | "landing" | "landed";

/**
 * One square picture of the strip, not a PlayerPicture: the strip repeats the
 * pot many times over, so only the winner's pictures burn, once it has
 * stopped. The winner is then named below with their level.
 */
function SlotAvatar({
	lit,
	player,
	mine,
}: {
	lit: boolean;
	player: PlayerCard | null;
	mine: boolean;
}) {
	const src = avatarAt(player?.avatar, AVATAR_SIZE_PX);
	const shape = cn("h-11 w-full rounded-lg", mine && "ring-2 ring-foreground");
	return (
		<span className="flex min-w-0 flex-1 justify-center px-0.5">
			<span className="relative isolate block w-full max-w-11">
				{src ? (
					// biome-ignore lint/performance/noImgElement: a small remote avatar, as in <Avatar>
					<img
						alt=""
						className={cn("object-cover", shape)}
						height={AVATAR_SIZE_PX}
						src={src}
						width={AVATAR_SIZE_PX}
					/>
				) : (
					<ClassSilhouette className={shape} seed={player?.name} />
				)}
				{lit ? <AvatarFire steamId={player?.steamId} /> : null}
			</span>
		</span>
	);
}

/** The pot as a strip of avatars that slides under the pointer. */
function PotStrip({
	strip,
	phase,
	viewerId,
	winnerId,
}: {
	strip: DrawStrip;
	phase: Phase;
	viewerId: string | null;
	winnerId: string | undefined;
}) {
	return (
		<div
			aria-hidden="true"
			className="pot-strip"
			data-phase={phase}
			style={
				{
					"--lap": `${strip.lapPx}px`,
					"--stop": `${strip.stopPx ?? strip.lapPx}px`,
				} as CSSProperties
			}
		>
			<div className="pot-tape">
				{Array.from({ length: strip.laps }, (_, lap) =>
					strip.slots.map(({ avatars, participant, widthPx }, i) => {
						const userId = participant.player?.userId;
						return (
							<div
								className="pot-slot"
								data-winner={winnerId && userId === winnerId ? "" : undefined}
								// biome-ignore lint/suspicious/noArrayIndexKey: laps repeat the same players in a fixed order
								key={`${lap}-${i}`}
								style={{ width: widthPx }}
							>
								{Array.from({ length: avatars }, (__, n) => (
									<SlotAvatar
										// biome-ignore lint/suspicious/noArrayIndexKey: the same avatar, repeated
										key={n}
										lit={phase === "landed" && userId === winnerId}
										mine={viewerId !== null && userId === viewerId}
										player={participant.player}
									/>
								))}
								{/* The player's shade in the chart below. */}
								<span
									className="absolute inset-x-0 bottom-0 h-1"
									style={{ background: shadeAt(i) }}
								/>
							</div>
						);
					})
				)}
			</div>
			<span className="pot-pointer" />
		</div>
	);
}

/** Stands where the winner will be named. */
function Undecided({ failed }: { failed: boolean }) {
	return failed ? (
		<>
			<p className="font-bold font-display text-lg">
				Couldn't load who won this round
			</p>
			<p className="text-muted-foreground text-sm">
				The round is over. The winner is in the jackpot history too.
			</p>
		</>
	) : (
		<p className="font-bold font-display text-2xl">Drawing…</p>
	);
}

/**
 * The draw of a round. The pot slides past the pointer while the server
 * draws; with the result it runs down and stops on the winner, who is then
 * named (`onLanded` runs then, once). When the winner is not in the snapshot,
 * or the page should keep still, the result shows at once. `onRetry` is there
 * when the winner could not be read: it asks for the result again.
 */
export function JackpotDraw({
	draw,
	viewerId,
	onLanded,
	onDismiss,
	onRetry,
}: {
	draw: DrawnRound;
	viewerId: string | null;
	onLanded: (message: string | null) => void;
	onDismiss: () => void;
	onRetry?: () => void;
}) {
	const { participants, result, round } = draw;
	const winnerId = result?.winner?.userId;
	const strip = useMemo(
		() => drawStrip(participants, winnerId, round),
		[participants, winnerId, round]
	);
	const runs = strip !== null && strip.stopPx !== null;
	const [landed, setLanded] = useState(false);
	const landedCallback = useRef(onLanded);
	landedCallback.current = onLanded;

	useEffect(() => {
		if (!result) {
			return;
		}
		const still = !runs || stillPage();
		// The cheer comes seconds from now: loaded by then, it is on time.
		warmTf2Sounds(["crowd-cheer"]);
		const stopShuffle = still
			? undefined
			: playTf2Sound("crate-shuffle", { loop: true });
		const timer = window.setTimeout(
			() => {
				stopShuffle?.();
				setLanded(true);
				playTf2Sound("crowd-cheer");
				if (result.youWon) {
					playSfx("purchaseBig");
				}
				landedCallback.current(result.message);
			},
			still ? 0 : LAND_MS
		);
		return () => {
			window.clearTimeout(timer);
			stopShuffle?.();
		};
	}, [result, runs]);

	let phase: Phase = "gliding";
	if (result) {
		phase = landed ? "landed" : "landing";
	}
	return (
		<div
			className={cn(
				"relative space-y-3 rounded-2xl bg-muted/50 p-4",
				landed && result?.youWon && "bg-success/15"
			)}
		>
			{strip && !onRetry && (runs || !result) ? (
				<PotStrip
					phase={phase}
					strip={strip}
					viewerId={viewerId}
					winnerId={winnerId}
				/>
			) : null}
			{landed && result?.youWon ? (
				<ConfettiBurst count={30} spread={140} />
			) : null}
			<div className="flex flex-col items-center gap-3 sm:flex-row">
				<div
					aria-atomic="true"
					className="min-w-0 flex-1 space-y-1 text-center sm:text-left"
					role="status"
				>
					<p className="text-muted-foreground text-xs uppercase tracking-wide">
						Super Jackpot #{round}
					</p>
					{landed && result ? (
						<div className="pot-winner space-y-1">
							<p className="flex items-center justify-center gap-2 font-bold font-display text-2xl tabular-nums sm:justify-start">
								<StakeAmount
									cents={result.sum}
									className="font-display"
									coins={result.coins}
								/>
							</p>
							<p className="inline-flex max-w-full flex-wrap items-center justify-center gap-x-2 gap-y-1 text-sm sm:justify-start">
								<PlayerChip player={result.winner} />
								<span className="text-muted-foreground">
									{result.youWon ? "You won it" : "won it"} with a{" "}
									{result.chance.toFixed(2)}% chance
								</span>
							</p>
						</div>
					) : (
						<Undecided failed={onRetry !== undefined} />
					)}
				</div>
				{onRetry ? (
					<Button onClick={onRetry} size="sm" variant="outline">
						Retry
					</Button>
				) : null}
				{landed || onRetry ? (
					<Button onClick={onDismiss} size="sm" variant="ghost">
						Dismiss
					</Button>
				) : null}
			</div>
		</div>
	);
}

"use client";

import {
	dailyNumber,
	dailySeed,
	randomSeed,
	type Side,
} from "@hype/contracts/climb-engine";
import { cn } from "@hype/ui/lib/utils";
import { ArrowUpLeftIcon, ArrowUpRightIcon } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { ClassIcon } from "@/components/core/class-icon";
import { Num } from "@/components/core/num";
import { useMe } from "@/hooks/use-me";
import { serverDate } from "@/lib/server-date";
import { readBest, writeBest } from "./climb-storage";
import { OverPanel, ReadyPanel } from "./panels";
import { CLIMB_TEAM_COLOR } from "./team-colors";
import {
	type Finished,
	type Hud,
	type Mode,
	type Stage,
	useClimb,
} from "./use-climb";
import { useClimbBests } from "./use-climb-board";
import { useClimbLook } from "./use-climb-look";
import { useClimbSave } from "./use-climb-save";

const KEYS: Record<string, Side | undefined> = {
	a: -1,
	A: -1,
	ArrowLeft: -1,
	ArrowRight: 1,
	d: 1,
	D: 1,
};

function stageLabel(stage: Stage): string {
	if (stage.kind === "failed") {
		return stage.why;
	}
	if (stage.kind === "map") {
		// The file is in: what is left is lighting it and handing it to the GPU.
		return stage.done >= 1
			? "Setting up the map"
			: `Loading the map ${Math.round(stage.done * 100)}%`;
	}
	return "Loading TF2 models";
}

export function ClimbGame() {
	/** The day of the climb on now: past midnight it stays on its own tower. */
	const [climbDay, setClimbDay] = useState<number | null>(null);
	const day = climbDay ?? dailyNumber(serverDate());
	const clockRef = useRef<HTMLDivElement | null>(null);
	const signedIn = Boolean(useMe().data);
	const { look, pick } = useClimbLook(signedIn);
	const save = useClimbSave(signedIn);
	const [mode, setMode] = useState<Mode>("daily");
	const [starting, setStarting] = useState<Mode | null>(null);
	const [banner, setBanner] = useState<{ id: number; name: string } | null>(
		null
	);
	const [localBest, setBest] = useState({ all: 0, today: 0 });
	const best = useClimbBests(localBest, day);
	const [last, setLast] = useState<Hud | null>(null);
	const modeRef = useRef(mode);
	modeRef.current = mode;
	/** The class of the climb on now and the tower it climbs, for its save. */
	const climbing = useRef({ cls: look.cls, seed: 0 });

	useEffect(() => {
		setBest({ all: readBest("best"), today: readBest(`daily:${day}`) });
	}, [day]);

	const { close } = save;
	const onOver = useCallback(
		({ hud: result, steps }: Finished) => {
			setLast(result);
			const { cls, seed } = climbing.current;
			close(cls, seed, { hud: result, steps }).catch(() => undefined);
			setBest((prev) => {
				const next = { ...prev };
				if (modeRef.current === "daily" && result.floor > prev.today) {
					next.today = result.floor;
					writeBest(`daily:${day}`, result.floor);
				}
				if (result.floor > prev.all) {
					next.all = result.floor;
					writeBest("best", result.floor);
				}
				return next;
			});
		},
		[close, day]
	);

	const onBanner = useCallback((name: string) => {
		setBanner({ id: Date.now(), name });
	}, []);

	useEffect(() => {
		if (!banner) {
			return;
		}
		const t = setTimeout(() => setBanner(null), 1800);
		return () => clearTimeout(t);
	}, [banner]);

	const { canvasRef, hud, phase, stage, start, step } = useClimb({
		clockRef,
		look,
		onBanner,
		onOver,
	});
	const failed = stage.kind === "failed";
	/** What the stage is still loading; a failure on the start panel says why itself. */
	const loading =
		stage.kind === "ready" || (failed && phase === "ready")
			? null
			: stageLabel(stage);

	const { open } = save;
	/** A daily climb starts at once on the day's tower while its run is
	 * asked for; a free climb waits (briefly) for the server's tower, and
	 * climbs one of its own when none comes. */
	const begin = useCallback(
		(next: Mode) => {
			if (starting) {
				return;
			}
			const today = dailyNumber(serverDate());
			const go = (seed: number) => {
				climbing.current = { cls: look.cls, seed };
				setClimbDay(today);
				setMode(next);
				setLast(null);
				start(next, seed);
			};
			if (next === "daily") {
				open("daily", today).catch(() => undefined);
				go(dailySeed(today));
				return;
			}
			setStarting(next);
			open("free", today)
				.catch(() => null)
				.then((run) => {
					setStarting(null);
					go(run?.seed ?? randomSeed());
				});
		},
		[look.cls, open, start, starting]
	);

	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			if (e.altKey || e.ctrlKey || e.metaKey) {
				return;
			}
			const target = e.target as HTMLElement | null;
			if (target?.closest("input, textarea, [contenteditable=true]")) {
				return;
			}
			const side = KEYS[e.key];
			if (phase === "playing" && side) {
				e.preventDefault();
				if (!e.repeat) {
					step(side);
				}
			}
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [phase, step]);

	const onPointer = (e: React.PointerEvent<HTMLCanvasElement>) => {
		if (phase !== "playing") {
			return;
		}
		const box = e.currentTarget.getBoundingClientRect();
		step(e.clientX - box.left < box.width / 2 ? -1 : 1);
	};

	return (
		<div className="relative isolate aspect-[2/3] w-full select-none overflow-hidden rounded-3xl bg-[#1b2440] sm:aspect-[5/4] lg:aspect-[16/10] xl:aspect-[16/9]">
			<canvas
				aria-label="The Climb game, in 3D in real TF2 maps. Use the left and right arrow keys, or tap the left or right half."
				className={cn(
					"absolute inset-0 size-full touch-manipulation transition-transform duration-500 motion-reduce:transition-none",
					// On a phone the panel takes the bottom of the frame, so the scene
					// stands higher until the climb starts: the climber stays in view.
					phase !== "playing" && "max-sm:-translate-y-[20%]",
					// A canvas that lost its graphics is a white sheet.
					failed && !stage.drawn && "invisible"
				)}
				onPointerDown={onPointer}
				ref={canvasRef}
			/>

			{phase === "playing" && (
				<div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-4 p-4 text-white sm:p-6">
					<div>
						<p className="font-semibold text-sm [text-shadow:0_1px_3px_rgba(0,0,0,0.7)]">
							Floor
						</p>
						<p className="font-display font-extrabold text-5xl tabular-nums leading-none [text-shadow:3px_3px_0_rgba(0,0,0,0.35)] sm:text-6xl">
							{hud.floor}
						</p>
						<p className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-black/45 px-2.5 py-1 font-semibold text-sm tabular-nums">
							<span className="size-3 rounded-full bg-[#f6c84f]" />
							<Num value={hud.coins} />
						</p>
					</div>
					{/* Each line on its own dark pill: the scene behind can be as light
					    as the letters. The loading line stands here too, away from the
					    climber and the arrows. */}
					<div className="flex flex-col items-end gap-1.5 font-semibold text-xs tabular-nums [&>p]:rounded-full [&>p]:bg-black/45 [&>p]:px-2.5 [&>p]:py-1">
						<p>{mode === "daily" ? `Daily #${day}` : "Free climb"}</p>
						<p>Best {mode === "daily" ? best.today : best.all}</p>
						{loading !== null && <p>{loading}</p>}
					</div>
				</div>
			)}

			<div
				className={cn(
					"group pointer-events-none absolute inset-x-4 top-[7.5rem] h-2.5 overflow-hidden rounded-full bg-black/35 transition-opacity sm:inset-x-auto sm:top-6 sm:left-1/2 sm:w-72 sm:-translate-x-1/2",
					phase === "playing" ? "opacity-100" : "opacity-0"
				)}
				ref={clockRef}
			>
				<div
					className="h-full w-full origin-left rounded-full bg-white group-data-[low=true]:animate-pulse group-data-[low=true]:bg-[#ff6b5e]"
					style={{ transform: "scaleX(var(--clock, 1))" }}
				/>
			</div>

			{phase === "playing" && (
				<div className="pointer-events-none absolute inset-x-0 bottom-0 flex justify-between p-4 text-white/85 sm:p-6">
					<span className="flex items-center gap-2 rounded-full bg-black/30 py-2 pr-3.5 pl-2.5 font-semibold text-sm">
						<ArrowUpLeftIcon className="size-5" />
						<span className="hidden sm:inline">← or A</span>
					</span>
					<span className="flex items-center gap-2 rounded-full bg-black/30 py-2 pr-2.5 pl-3.5 font-semibold text-sm">
						<span className="hidden sm:inline">→ or D</span>
						<ArrowUpRightIcon className="size-5" />
					</span>
				</div>
			)}

			{banner !== null && (
				<div
					className="motion-safe:fade-in motion-safe:zoom-in-95 pointer-events-none absolute inset-x-0 top-1/4 text-center text-white motion-safe:animate-in"
					key={banner.id}
				>
					<p className="font-semibold text-xs uppercase tracking-[0.3em] opacity-85">
						Now entering
					</p>
					<p className="font-display font-extrabold text-4xl uppercase [text-shadow:4px_4px_0_rgba(0,0,0,0.35)] sm:text-6xl">
						{banner.name}
					</p>
				</div>
			)}

			{failed && !stage.drawn && (
				// Nothing is drawn (no WebGL, or the stage itself did not load,
				// logged once): the climber's class on the team's colour where
				// the tower would stand. When only the map is missing the stage
				// still draws the class model in its team, so no picture covers it.
				<div className="pointer-events-none absolute inset-x-0 top-[24%] grid h-[32%] w-full place-items-center sm:inset-x-auto sm:top-[12%] sm:right-[6%] sm:h-[76%] sm:w-[42%]">
					<span
						className="grid size-20 place-items-center rounded-full"
						style={{ background: CLIMB_TEAM_COLOR[look.team] }}
					>
						<ClassIcon className="size-12" tfClass={look.cls} />
					</span>
				</div>
			)}

			{loading !== null && phase !== "playing" && (
				// Below `xl` the panel fills the game's height and shows the line itself.
				<div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 hidden justify-center p-4 xl:flex">
					<p className="rounded-full bg-black/55 px-3.5 py-1.5 font-semibold text-sm text-white tabular-nums">
						{loading}
					</p>
				</div>
			)}

			{phase === "ready" && (
				<ReadyPanel
					bestToday={best.today}
					blocked={failed ? stage.why : null}
					day={day}
					loading={loading}
					look={look}
					onLook={pick}
					onStart={begin}
					starting={starting}
				/>
			)}
			{phase === "over" && last !== null && (
				<OverPanel
					best={best}
					day={day}
					hud={last}
					loading={loading}
					look={look}
					mode={mode}
					onLook={pick}
					onStart={begin}
					save={save.status}
					starting={starting}
				/>
			)}
		</div>
	);
}

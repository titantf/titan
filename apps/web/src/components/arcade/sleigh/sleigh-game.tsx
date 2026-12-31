"use client";

import type { SleighMode } from "@hype/contracts/sleigh";
import { sleighDay, sleighDaySeed } from "@hype/contracts/sleigh-season";
import { Button } from "@hype/ui/components/button";
import { XIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useRef, useState } from "react";

import { SfxToggle } from "@/components/core/micro/sfx-toggle";
import { ShowIn3dButton } from "@/components/site/show-in-3d";
import { useMe } from "@/hooks/use-me";
import { formatNumberFull } from "@/lib/format";
import { serverDate } from "@/lib/server-date";
import { toast } from "@/lib/toast";
import { SleighHudLayer } from "./sleigh-hud";
import { SleighResult } from "./sleigh-result";
import { useFullStage } from "./use-full-stage";
import { type FinishedSleigh, useSleigh } from "./use-sleigh";
import { useSleighBoard } from "./use-sleigh-board";
import { useSleighControls } from "./use-sleigh-controls";
import { useSleighSave } from "./use-sleigh-save";
import { useSleighStage } from "./use-sleigh-stage";
import "./sleigh.css";

const NAMES: Readonly<Record<SleighMode, string>> = {
	daily: "Today's route",
	free: "Random route",
};

/** A route nobody was issued, for a run that is not saved. */
const anySeed = () => crypto.getRandomValues(new Uint32Array(1))[0] ?? 1;

/** Both ways to fly, the one to press first in front. */
function Starts({
	first,
	loading,
	onStart,
	starting,
	verb,
}: {
	first: SleighMode;
	loading: boolean;
	onStart: (mode: SleighMode) => void;
	starting: boolean;
	/** What the first button says instead of the route's name. */
	verb?: string;
}) {
	const second = first === "daily" ? "free" : "daily";
	return (
		<div className="flex flex-wrap gap-2.5">
			<Button
				className="sleigh-button sleigh-button-main flex-1 sm:flex-none"
				disabled={loading || starting}
				onClick={() => onStart(first)}
				type="button"
			>
				{loading
					? "Loading the town"
					: (verb ?? `Fly ${NAMES[first].toLowerCase()}`)}
			</Button>
			<Button
				className="sleigh-button flex-1 sm:flex-none"
				disabled={loading || starting}
				onClick={() => onStart(second)}
				type="button"
			>
				{NAMES[second]}
			</Button>
		</div>
	);
}

/** Your best on today's route, once there is one. */
function OwnBest() {
	const { data } = useSleighBoard(null);
	const best = data?.today?.me;
	return best ? (
		<p className="text-sm text-white/85">
			Your best today: {formatNumberFull(best.score)}, #
			{formatNumberFull(best.rank)}
		</p>
	) : null;
}

/**
 * The game. Everyone can fly; a signed-in player's run is flown again by the
 * server and counts. A run on today's route starts at once, while the server
 * is asked for it; a random one waits a moment for the server's route.
 */
export function SleighGame() {
	const box = useRef<HTMLDivElement>(null);
	const router = useRouter();
	const signedIn = Boolean(useMe().data);
	const [mode, setMode] = useState<SleighMode>("daily");
	const [starting, setStarting] = useState(false);
	const onClosed = useCallback(() => {
		toast.info("Smissmas Sleigh Run is closed until next December.");
		router.refresh();
	}, [router]);
	const { close, open, status } = useSleighSave(signedIn, onClosed);
	const stage = useSleighStage();
	const onOver = useCallback(
		({ moves, seed }: FinishedSleigh) => {
			close(seed, moves).catch(() => undefined);
		},
		[close]
	);
	const play = useSleigh(stage, onOver);
	const { hud, leave, pause, paused, result, screen, start } = play;
	const controls = useSleighControls(play);
	useFullStage(box, screen !== "ready");

	const begin = (next: SleighMode) => {
		setMode(next);
		box.current?.focus({ preventScroll: true });
		if (next === "daily") {
			const day = sleighDay(serverDate());
			open({ day, mode: "daily" }).catch(() => undefined);
			start(sleighDaySeed(day));
			return;
		}
		setStarting(true);
		open({ mode: "free" })
			.catch(() => null)
			.then((run) => {
				setStarting(false);
				start(run?.seed ?? anySeed());
			});
	};

	const loading = stage.painter === null;
	return (
		<div className="sleigh-stage" data-screen={screen} ref={box} tabIndex={-1}>
			<canvas
				aria-label="Smissmas Sleigh Run: a sleigh over snowy roofs at night"
				className="sleigh-canvas"
				key={stage.flat ? "flat" : "3d"}
				ref={stage.canvas}
				role="img"
			/>
			{screen === "flying" ? (
				<div className="sleigh-surface" {...controls} />
			) : null}
			{screen === "flying" && hud ? (
				<SleighHudLayer hud={hud} play={play} />
			) : null}

			{screen === "ready" ? (
				<div className="sleigh-layer flex flex-col justify-end">
					<div className="sleigh-panel space-y-3 p-4 sm:max-w-lg">
						<p className="font-semibold text-pretty">
							<span className="pointer-coarse:hidden">
								Steer with the mouse. Click drops a present, right click drops
								coal.
							</span>
							<span className="pointer-coarse:inline hidden">
								Drag to steer, tap to drop a present.
							</span>
						</p>
						<OwnBest />
						<Starts
							first="daily"
							loading={loading}
							onStart={begin}
							starting={starting}
						/>
					</div>
				</div>
			) : null}
			{screen === "ready" && stage.offer ? (
				<ShowIn3dButton
					className="inset-auto top-3 right-3 m-0"
					onClick={stage.show}
				/>
			) : null}

			{screen === "flying" && paused && !result ? (
				<div className="sleigh-layer grid place-items-center">
					<div className="sleigh-panel w-full max-w-xs space-y-3 p-4">
						<div className="flex items-center justify-between gap-3">
							<h2 className="font-display font-extrabold text-2xl uppercase leading-none">
								Paused
							</h2>
							<SfxToggle className="size-10 text-white hover:bg-white/15 hover:text-white" />
						</div>
						<div className="grid gap-2">
							<Button
								autoFocus
								className="sleigh-button sleigh-button-main"
								onClick={() => pause(false)}
								type="button"
							>
								Resume
							</Button>
							<Button className="sleigh-button" onClick={leave} type="button">
								End run
							</Button>
						</div>
					</div>
				</div>
			) : null}

			{screen === "over" && result ? (
				<div className="sleigh-layer grid items-end overflow-y-auto sm:place-items-center lg:justify-items-end">
					<div className="sleigh-panel relative w-full max-w-md space-y-4 p-4 sm:p-5">
						<Button
							aria-label="Close"
							className="sleigh-button absolute top-3 right-3 size-10 p-0"
							onClick={leave}
							type="button"
						>
							<XIcon aria-hidden />
						</Button>
						<SleighResult result={result} status={status} />
						<Starts
							first={mode}
							loading={loading}
							onStart={begin}
							starting={starting}
							verb="Fly again"
						/>
					</div>
				</div>
			) : null}
		</div>
	);
}

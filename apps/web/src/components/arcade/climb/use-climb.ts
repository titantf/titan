"use client";

import type { Run, Side } from "@hype/contracts/climb-engine";
import { ZONES } from "@hype/contracts/climb-engine";
import { useCallback, useEffect, useRef, useState } from "react";
import { reportModelFailure } from "@/lib/model-failure";
import type { Look } from "./climber";
import type { Game, Mode, Phase } from "./scene";
import { advance, newGame, stepGame } from "./scene";
import type { ClimbWorld } from "./world";

export type { Mode, Phase, Team } from "./scene";

export interface Hud {
	coins: number;
	death: Run["death"];
	floor: number;
}

/** A finished climb: what the player saw, and the steps the server replays. */
export interface Finished {
	hud: Hud;
	steps: Game["steps"];
}

/** What the 3D stage is doing: starting, loading a map (0 to 1), ready, or
 * unable to run here. */
export type Stage =
	| { kind: "starting" }
	| { done: number; kind: "map" }
	| { kind: "ready" }
	| { kind: "failed"; why: string };

const hudOf = (run: Run): Hud => ({
	coins: run.coins,
	death: run.death,
	floor: run.floor,
});

/** Marks the canvas with the class on show and how large he is drawn, for
 * the page checks in apps/web/scripts/climb. */
function markClimber(
	canvas: HTMLCanvasElement | null,
	made: ClimbWorld | null,
	look: Look
) {
	if (canvas && made) {
		canvas.dataset.climber = `${look.cls} ${made.scale().toFixed(3)}`;
	}
}

/** Draws the clock bar: how full it is, and whether it is running low. */
function showClock(bar: HTMLDivElement | null, run: Run) {
	if (!bar) {
		return;
	}
	bar.style.setProperty("--clock", String(run.clock));
	bar.dataset.low = String(run.clock < 0.3 && run.alive && run.started);
}

/** Runs the 3D stage, the clock and the input for one climb. */
export function useClimb(opts: {
	clockRef: React.RefObject<HTMLDivElement | null>;
	look: Look;
	onBanner: (name: string) => void;
	onOver: (finished: Finished) => void;
}) {
	const canvasRef = useRef<HTMLCanvasElement | null>(null);
	const [phase, setPhase] = useState<Phase>("ready");
	const [hud, setHud] = useState<Hud>({ coins: 0, death: null, floor: 0 });
	const [stage, setStage] = useState<Stage>({ kind: "starting" });
	const game = useRef<Game | null>(null);
	const world = useRef<ClimbWorld | null>(null);
	const latest = useRef(opts);
	latest.current = opts;
	const { cls, team } = opts.look;
	game.current ??= newGame("daily", team, "ready");
	if (game.current.phase === "ready") {
		// The climber behind the start screen wears the team being picked.
		game.current.team = team;
	}

	/** Starts a climb on the tower of `seed` (the server's, or a local one
	 * when no run was issued). */
	const start = useCallback((mode: Mode, seed?: number) => {
		game.current = newGame(mode, latest.current.look.team, "playing", seed);
		setHud({ coins: 0, death: null, floor: 0 });
		setPhase("playing");
	}, []);

	const step = useCallback((side: Side) => {
		const g = game.current;
		if (!(g && g.phase === "playing" && g.run.alive)) {
			return;
		}
		const { zone } = stepGame(g, side);
		if (zone !== null) {
			latest.current.onBanner(ZONES[zone]?.name ?? "");
		}
		setHud(hudOf(g.run));
	}, []);

	useEffect(() => {
		const made = world.current;
		const look = { cls, team };
		made
			?.setLook(look)
			.then(() => markClimber(canvasRef.current, made, look))
			.catch(() => undefined);
	}, [cls, team]);

	useEffect(() => {
		const canvas = canvasRef.current;
		if (!canvas) {
			return;
		}
		let frame = 0;
		let gone = false;
		let disposeStage: (() => void) | null = null;

		const boot = async () => {
			const tf = await import("@hype/tf-stage");
			if (!tf.hasWebGL()) {
				setStage({ kind: "failed", why: "This browser can't draw 3D." });
				return;
			}
			const playStage = await tf.createPlayStage(canvas);
			if (gone) {
				playStage.dispose();
				return;
			}
			disposeStage = playStage.dispose;
			const { createClimbWorld } = await import("./world");
			const { look } = latest.current;
			const made = await createClimbWorld(playStage, look, {
				onLoading: (done) =>
					setStage(done === null ? { kind: "ready" } : { done, kind: "map" }),
				onMapFailed: (error) => {
					if (gone) {
						return;
					}
					// MissingClearance: this build ships without the maps' grids.
					if (error instanceof Error && error.name === "MissingClearance") {
						setStage({
							kind: "failed",
							why: "Climb's maps aren't part of this build, so the tower can't be climbed here.",
						});
						return;
					}
					reportModelFailure("climb", error);
					setStage({
						kind: "failed",
						why: "The map didn't load. Reload the page to try again.",
					});
				},
			});
			if (gone) {
				made.dispose();
				return;
			}
			world.current = made;
			markClimber(canvas, made, look);
			// A class picked while the stage was loading.
			const picked = latest.current.look;
			if (picked.cls !== look.cls || picked.team !== look.team) {
				made
					.setLook(picked)
					.then(() => markClimber(canvas, made, picked))
					.catch(() => undefined);
			}
			let last = performance.now();
			let size = "";
			const loop = (now: number) => {
				frame = requestAnimationFrame(loop);
				const g = game.current;
				if (!g) {
					return;
				}
				const dt = Math.min(0.05, (now - last) / 1000);
				last = now;
				const { done, timedOut } = advance(g, dt);
				if (timedOut) {
					setHud(hudOf(g.run));
				}
				if (done) {
					g.phase = "over";
					setPhase("over");
					latest.current.onOver({ hud: hudOf(g.run), steps: g.steps });
				}
				const now2 = `${canvas.clientWidth}x${canvas.clientHeight}`;
				if (now2 !== size) {
					size = now2;
					made.resize(canvas.clientWidth, canvas.clientHeight);
				}
				made.sync(g, dt);

				showClock(latest.current.clockRef.current, g.run);
			};
			frame = requestAnimationFrame(loop);
		};
		boot().catch((error: unknown) => {
			if (!gone) {
				reportModelFailure("climb", error);
				setStage({
					kind: "failed",
					why: "The 3D stage didn't load. Reload the page to try again.",
				});
			}
		});
		return () => {
			gone = true;
			cancelAnimationFrame(frame);
			world.current?.dispose();
			world.current = null;
			disposeStage?.();
		};
	}, []);

	return { canvasRef, hud, phase, stage, start, step };
}

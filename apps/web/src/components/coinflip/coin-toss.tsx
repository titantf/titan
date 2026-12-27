"use client";

import { Button } from "@hype/ui/components/button";
import { RotateCcwIcon } from "lucide-react";
import {
	type CSSProperties,
	useEffect,
	useRef,
	useState,
	useSyncExternalStore,
} from "react";

import { canTurn } from "@/components/core/coin/coin-3d";
import { addLiveCoin } from "@/components/core/coin/coin-runtime";
import type { CoinStage } from "@/components/core/coin/coin-scene";
import { ConfettiBurst } from "@/components/core/micro/confetti-burst";
import { prefersReducedMotion, subscribeReducedMotion } from "@/lib/a11y";
import { playSfx } from "@/lib/sfx";
import {
	IDLE_TILT,
	idlePose,
	restPose,
	TOSS_MS,
	tossFrom,
	tossFromRest,
	tossPose,
} from "./coin-flight";
import type { Side } from "./types";
import "@/arcade-coin.css";

/** idle: the lobby waits, or the toss is about to start. */
type CoinState = "idle" | "toss" | "landed";

/**
 * The edge of the CSS coin: discs between its faces, each this far from
 * the middle (1 is a face).
 */
const EDGES = [-0.8, -0.6, -0.4, -0.2, 0, 0.2, 0.4, 0.6, 0.8];

/** No travel: reduced motion or the Quiet look. */
function stillPage() {
	return (
		prefersReducedMotion() ||
		document.documentElement.hasAttribute("data-quiet")
	);
}

function subscribeStill(listener: () => void) {
	const stop = subscribeReducedMotion(listener);
	const observer = new MutationObserver(listener);
	observer.observe(document.documentElement, {
		attributeFilter: ["data-quiet"],
		attributes: true,
	});
	return () => {
		stop();
		observer.disconnect();
	};
}

const movesOnServer = () => false;

/**
 * The tosses of a settled flip. The first starts by itself, once the tab is
 * in view; `replay` starts another. `onLanded` runs as each one lands.
 */
function useTosses(side: Side | null, onLanded: (() => void) | undefined) {
	const [tosses, setTosses] = useState(0);
	const [landed, setLanded] = useState(false);
	const landedCallback = useRef(onLanded);
	landedCallback.current = onLanded;

	useEffect(() => {
		if (side === null || tosses > 0) {
			return;
		}
		const start = () => {
			if (!document.hidden) {
				setTosses(1);
			}
		};
		start();
		document.addEventListener("visibilitychange", start);
		return () => document.removeEventListener("visibilitychange", start);
	}, [side, tosses]);

	useEffect(() => {
		if (tosses === 0) {
			return;
		}
		const still = stillPage();
		const land = () => {
			setLanded(true);
			if (!still) {
				playSfx("coin");
			}
			landedCallback.current?.();
		};
		const timer = window.setTimeout(land, still ? 0 : TOSS_MS);
		return () => window.clearTimeout(timer);
	}, [tosses]);

	const replay = () => {
		setLanded(false);
		setTosses((n) => n + 1);
	};
	let state: CoinState = "idle";
	if (side !== null && tosses > 0) {
		state = landed ? "landed" : "toss";
	}
	return { again: tosses > 1, replay, state };
}

/**
 * Draws the coin live in 3D (the shared CoinStage) into the canvas of the
 * returned ref, in the move `state` asks for. `ready` once its first frame
 * is in; never with reduced motion, the Quiet look, data saver or no WebGL.
 */
function useLiveCoin(state: CoinState, side: Side | null) {
	const canvasRef = useRef<HTMLCanvasElement>(null);
	const [ready, setReady] = useState(false);
	const move = useRef({ from: tossFrom(0), side, since: 0, state });

	// A new state starts its move now. A toss takes over from the turn the
	// waiting coin was in, or from the side it lies on, so it does not jump.
	useEffect(() => {
		const m = move.current;
		const now = performance.now();
		m.from =
			m.state === "idle" || side === null
				? tossFrom(idlePose(now).yaw)
				: tossFromRest(side);
		m.side = side;
		m.since = now;
		m.state = state;
	}, [state, side]);

	useEffect(() => {
		const canvas = canvasRef.current;
		if (!(canvas && canTurn())) {
			return;
		}
		const pose = (stage: CoinStage, now: number) => {
			const m = move.current;
			if (m.state === "idle" || m.side === null) {
				const { yaw, sweep } = idlePose(now);
				stage.pose(yaw, sweep, IDLE_TILT);
				return false;
			}
			const since = now - m.since;
			const p =
				m.state === "toss"
					? tossPose(since / TOSS_MS, m.from, m.side)
					: restPose(m.side, since);
			stage.toss(p.flip, p.yaw, p.sweep);
			return m.state === "toss";
		};
		let coin: ReturnType<typeof addLiveCoin> | null = null;
		let observer: IntersectionObserver | null = null;
		const begin = () => {
			const px = Math.round(
				canvas.clientWidth * Math.min(window.devicePixelRatio || 1, 2)
			);
			coin = addLiveCoin(
				canvas,
				px,
				() => setReady(true),
				() => setReady(false),
				"flip",
				pose
			);
			observer = new IntersectionObserver((entries) => {
				coin?.setVisible(entries.at(-1)?.isIntersecting === true);
			});
			observer.observe(canvas);
		};
		const hasIdle = "requestIdleCallback" in window;
		const idle = hasIdle
			? window.requestIdleCallback(begin, { timeout: 1500 })
			: window.setTimeout(begin, 800);
		return () => {
			if (hasIdle) {
				window.cancelIdleCallback(idle);
			} else {
				window.clearTimeout(idle);
			}
			observer?.disconnect();
			coin?.stop();
		};
	}, []);

	return { canvasRef, ready };
}

/**
 * The coin of a coinflip: struck gold, RED's bomb in red enamel on one
 * face and BLU's wrench in blue enamel on the other. While the lobby waits
 * (`side` null) it turns slowly. Once the flip is settled, also when it was
 * over before the page opened, it is tossed and lands on the winning side
 * after two seconds; `onLanded` then runs. Replay tosses it again to the
 * same side (`onReplay` runs first, to hide the result): it only plays the
 * animation, the result is the stored one.
 *
 * The coin is drawn live in 3D once three.js has loaded (the model of the
 * currency coins, coin-scene.js). Until then, and with data saver or no
 * WebGL, it is the CSS coin of arcade-coin.css with pictures of the same
 * model on its faces. A toss is never handed from one to the other half way.
 *
 * The caption is a polite status region, so the result is read out when the
 * coin lands, and not only to the player whose join settled it. Reduced
 * motion and the Quiet look: no toss and no Replay, the result at once.
 */
export function CoinToss({
	side,
	result,
	celebrate = false,
	onLanded,
	onReplay,
}: {
	side: Side | null;
	result: string;
	/** Confetti as it first lands (the viewer won just now). */
	celebrate?: boolean;
	onLanded?: () => void;
	onReplay?: () => void;
}) {
	const { again, replay, state } = useTosses(side, onLanded);
	const still = useSyncExternalStore(subscribeStill, stillPage, movesOnServer);

	const { canvasRef, ready } = useLiveCoin(state, side);
	// The live coin takes over between moves, not in the middle of a toss.
	const [onLive, setOnLive] = useState(false);
	useEffect(() => {
		if (state !== "toss") {
			setOnLive(ready);
		}
	}, [ready, state]);

	const landed = state === "landed";
	return (
		<div className="flex w-56 max-w-full flex-col items-center gap-1">
			<div
				aria-hidden="true"
				className="coin-stage"
				data-again={again ? "" : undefined}
				data-live={onLive ? "" : undefined}
				data-side={state === "idle" ? undefined : (side ?? undefined)}
				data-state={state}
			>
				<span className="coin-shadow" />
				<span className="coin-ring" />
				<div className="coin-lift">
					<div className="coin">
						{EDGES.map((z) => (
							<span
								className="coin-edge"
								key={z}
								style={{ "--z": z } as CSSProperties}
							/>
						))}
						<span className="coin-band" data-turn="x" />
						<span className="coin-band" data-turn="y" />
						<span className="coin-face" data-side="1" />
						<span className="coin-face" data-side="2" />
					</div>
					<canvas className="coin-live" ref={canvasRef} />
				</div>
				{celebrate && landed && !again ? (
					<ConfettiBurst className="top-[55%]" count={28} spread={130} />
				) : null}
			</div>
			{side === null ? null : (
				<>
					<div className="grid text-center font-medium text-sm *:col-start-1 *:row-start-1">
						{/* Keeps the room of the result, so nothing moves as it lands. */}
						<span aria-hidden="true" className="invisible">
							{result}
						</span>
						<p aria-atomic="true" role="status">
							{landed ? result : "Flipping…"}
						</p>
					</div>
					{still ? null : (
						<Button
							className="mt-1"
							disabled={!landed}
							onClick={() => {
								onReplay?.();
								replay();
							}}
							size="sm"
							variant="ghost"
						>
							<RotateCcwIcon aria-hidden="true" />
							Replay
						</Button>
					)}
				</>
			)}
		</div>
	);
}

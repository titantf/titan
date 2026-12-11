"use client";

import { cn } from "@hype/ui/lib/utils";
import type { ReactNode } from "react";
import { useEffect, useRef, useState } from "react";

import { ClassIcon } from "@/components/servers/player-faces";
import { classOfModelUrl, reportModelFailure } from "@/lib/model-failure";
import type { Viewer, WornView } from "./engine";
import type { WornModels } from "./look";

// A page gets at most three live figures (a podium); each is a WebGL context
// with its own textures. Any figure past that shows its fallback picture.
const MAX_LIVE = 3;
const live = new Set<symbol>();

/**
 * A player's worn look as a live 3D figure: the class model in its team
 * colours, wearing its cosmetics, playing the game's standing loop. Drag
 * (or swipe sideways) to turn it.
 *
 * three.js loads only when this mounts (a dynamic import of ./engine), so it
 * never counts toward a page's first load. The picture given as `fallback`
 * (the class silhouette when none is given) shows while the model loads, when
 * WebGL is missing, when a model fails (logged once, model-failure.ts), and
 * on a fourth figure of the same page. With reduced motion or the Quiet
 * look the figure stands still in its best moment; it can still be turned.
 * Drawing stops while the figure is off screen or the tab is hidden.
 * Styles: worn-look.css.
 */
export function WornLook3D({
	models,
	view = "full",
	turn = "sway",
	animate = true,
	fallback,
	label,
	className,
	onReady,
	onFail,
}: {
	models: WornModels;
	view?: WornView;
	/** What the figure does when nobody drags it. */
	turn?: "sway" | "spin" | "none";
	animate?: boolean;
	/** Shown until the model is drawn, and when it cannot be. */
	fallback?: ReactNode;
	/** Accessible name; without one the figure is decorative. */
	label?: string;
	className?: string;
	onReady?: () => void;
	/** The model could not be drawn; the fallback stays. */
	onFail?: () => void;
}) {
	const stage = useRef<HTMLSpanElement>(null);
	const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
	const ready = useRef(onReady);
	const fail = useRef(onFail);
	useEffect(() => {
		ready.current = onReady;
		fail.current = onFail;
	}, [onReady, onFail]);
	const key = JSON.stringify(models);

	useEffect(() => {
		const host = stage.current;
		if (!host) {
			return;
		}
		if (live.size >= MAX_LIVE) {
			setState("failed");
			fail.current?.();
			return;
		}
		const me = Symbol("worn-look");
		live.add(me);
		setState("loading");
		// Each viewer gets a canvas of its own: giving a context back to the
		// GPU ends it for good, so a canvas is never reused.
		const canvas = document.createElement("canvas");
		canvas.className = "worn-look-canvas";
		host.append(canvas);
		const still =
			!animate ||
			window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
			document.documentElement.hasAttribute("data-quiet");
		let viewer: Viewer | null = null;
		let gone = false;
		let onScreen = true;
		const sync = () => viewer?.setRunning(onScreen && !document.hidden);
		const watcher = new IntersectionObserver(([entry]) => {
			onScreen = entry?.isIntersecting ?? true;
			sync();
		});
		watcher.observe(host);
		document.addEventListener("visibilitychange", sync);

		const parsed = JSON.parse(key) as WornModels;
		import("./engine")
			.then(({ createViewer }) => {
				if (gone) {
					return null;
				}
				return createViewer({
					...parsed,
					animate: !still,
					canvas,
					onReady: () => {
						if (!gone) {
							setState("ready");
							ready.current?.();
						}
					},
					turn: still ? "none" : turn,
					view,
				});
			})
			.then((made) => {
				if (gone) {
					made?.dispose();
					return;
				}
				viewer = made;
				sync();
			})
			.catch((error: unknown) => {
				if (!gone) {
					reportModelFailure("worn look", `${parsed.player}: ${error}`);
					setState("failed");
					fail.current?.();
				}
			});

		return () => {
			gone = true;
			watcher.disconnect();
			document.removeEventListener("visibilitychange", sync);
			viewer?.dispose();
			canvas.remove();
			live.delete(me);
		};
	}, [key, view, turn, animate]);

	return (
		<span
			{...(label
				? { "aria-label": label, role: "img" }
				: { "aria-hidden": true })}
			className={cn("worn-look", className)}
			data-state={state}
		>
			{state === "ready" ? null : (
				<span className="worn-look-fallback">
					{fallback ?? <ClassPicture player={models.player} />}
				</span>
			)}
			<span className="worn-look-stage" ref={stage} />
		</span>
	);
}

/** The class silhouette of a player model, for figures given no picture. */
function ClassPicture({ player }: { player: string }) {
	const tfClass = classOfModelUrl(player);
	return tfClass ? <ClassIcon className="size-full" tfClass={tfClass} /> : null;
}

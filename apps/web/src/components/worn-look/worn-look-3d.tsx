"use client";

import { cn } from "@hype/ui/lib/utils";
import { type ReactNode, useEffect, useRef, useState } from "react";

import { ClassIcon } from "@/components/core/class-icon";
import { useStageControl } from "@/components/items/inspect/stage-control";
import { ShowIn3dButton } from "@/components/site/show-in-3d";
import { useStill3d } from "@/hooks/use-lite";
import { useUsable } from "@/hooks/use-usable";
import { prefersReducedMotion } from "@/lib/a11y";
import { classOfModelUrl, reportModelFailure } from "@/lib/model-failure";
import type { Viewer, WornView } from "./engine";
import type { AttachedEffect, WornModels } from "./look";
import { useReached } from "./use-reached";

// A page gets at most three figures with a WebGL context of their own (a
// podium); any past that shows its fallback picture. `shared` figures all
// draw through one context (engine-shared.ts) and do not count here.
const MAX_LIVE = 3;
const live = new Set<symbol>();

/**
 * A player's worn look as a live 3D figure: the class model in its team
 * colours, wearing its cosmetics, playing the game's standing loop. Drag
 * (or swipe sideways) to turn it.
 *
 * three.js loads only when this comes on screen and the page is usable (a
 * dynamic import of ./engine), so it never counts toward a page's first load.
 * The picture given as `fallback` (the class icon when none is given) shows
 * until then, while the model loads, when WebGL is missing, when a model fails
 * (logged once, model-failure.ts), and on a fourth figure of the same page
 * that is not `shared`. A page with a
 * whole squad (the Play page) makes its figures `shared`: one WebGL context
 * draws them all. With reduced motion or the Quiet
 * look the figure stands still in its best moment; it can still be turned.
 * Drawing stops while the figure is off screen or the tab is hidden.
 * In low performance mode the fallback stays, with a button that loads the
 * figure (a figure without a label is one of many and gets no button).
 * `models.effects` can change without loading the figure again.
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
	buttonClassName,
	onReady,
	onFail,
	shared = false,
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
	/** Moves the "Show in 3D" button of low performance mode off the figure. */
	buttonClassName?: string;
	onReady?: () => void;
	/** The model could not be drawn; the fallback stays. */
	onFail?: () => void;
	/** Draw through the page's one shared WebGL context (many figures). */
	shared?: boolean;
}) {
	const stage = useRef<HTMLSpanElement>(null);
	// The item viewer: its 3D was asked for, and it zooms the figure.
	const control = useStageControl();
	const { hold, offer, show } = useStill3d(control !== null);
	const usable = useUsable();
	const reached = useReached(stage) && usable;
	const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
	/** How often the graphics were lost; each time the figure starts again. */
	const [losses, setLosses] = useState(0);
	const ready = useRef(onReady);
	const fail = useRef(onFail);
	useEffect(() => {
		ready.current = onReady;
		fail.current = onFail;
	}, [onReady, onFail]);
	// The effects on attachments swap on the figure already drawn; whether
	// there are any decides the kind of figure, so it is part of the key.
	const { effects, ...figure } = models;
	const key = JSON.stringify({ ...figure, effects: effects ? [] : undefined });
	const effectsKey = JSON.stringify(effects ?? null);
	const wanted = useRef(effects);
	const current = useRef<Viewer | null>(null);

	useEffect(() => {
		const host = stage.current;
		if (!host) {
			return;
		}
		if (hold || !reached) {
			setState("loading");
			return;
		}
		const tell = (next: "loading" | "ready" | "failed") => {
			setState(next);
			control?.report(next);
		};
		// The one figure of the item viewer is always drawn.
		const counted = !(shared || control);
		if (counted && live.size >= MAX_LIVE) {
			tell("failed");
			fail.current?.();
			return;
		}
		const me = Symbol("worn-look");
		if (counted) {
			live.add(me);
		}
		tell("loading");
		// Each viewer gets a canvas of its own: giving a context back to the
		// GPU ends it for good, so a canvas is never reused.
		const canvas = document.createElement("canvas");
		canvas.className = "worn-look-canvas";
		host.append(canvas);
		const still =
			!animate ||
			prefersReducedMotion() ||
			document.documentElement.hasAttribute("data-quiet");
		let viewer: Viewer | null = null;
		let detach: (() => void) | undefined;
		let forget: (() => void) | undefined;
		let gone = false;
		let onScreen = true;
		const sync = () => viewer?.setRunning(onScreen && !document.hidden);
		const watcher = new IntersectionObserver((entries) => {
			onScreen = entries.at(-1)?.isIntersecting ?? true;
			sync();
		});
		watcher.observe(host);
		document.addEventListener("visibilitychange", sync);

		const parsed = JSON.parse(key) as WornModels;
		Promise.all([import("@hype/tf-stage"), import("./engine")])
			.then(([{ hasWebGL, MOST_LOSSES, onContextLost }, { createViewer }]) => {
				if (gone) {
					return null;
				}
				// Checked before the model downloads. Not a failure to log: this
				// browser draws no 3D at all, or keeps taking the graphics back.
				if (!hasWebGL() || losses > MOST_LOSSES) {
					tell("failed");
					fail.current?.();
					return null;
				}
				forget = onContextLost(canvas, () => setLosses(losses + 1));
				return createViewer({
					...parsed,
					animate: !still,
					canvas,
					effects: wanted.current,
					onReady: () => {
						if (!gone) {
							tell("ready");
							ready.current?.();
						}
					},
					shared,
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
				current.current = made;
				detach = made ? control?.attach(made) : undefined;
				// Effects picked while the figure was loading.
				if (made && wanted.current) {
					made.setEffects(wanted.current);
				}
				sync();
			})
			.catch((error: unknown) => {
				if (!gone) {
					reportModelFailure("worn look", `${parsed.player}: ${error}`);
					tell("failed");
					fail.current?.();
				}
			});

		return () => {
			gone = true;
			forget?.();
			watcher.disconnect();
			document.removeEventListener("visibilitychange", sync);
			detach?.();
			viewer?.dispose();
			current.current = null;
			canvas.remove();
			live.delete(me);
		};
	}, [hold, reached, key, view, turn, animate, shared, control, losses]);

	// After the effect above, so a figure that is still loading takes these.
	useEffect(() => {
		const list = JSON.parse(effectsKey) as AttachedEffect[] | null;
		wanted.current = list ?? undefined;
		current.current?.setEffects(list ?? []);
	}, [effectsKey]);

	const named = label
		? ({ "aria-label": label, role: "img" } as const)
		: ({ "aria-hidden": true } as const);
	const button = offer && label !== undefined;
	return (
		<span
			// An image hides what is in it, so beside the button only the
			// picture is one.
			{...(button ? {} : named)}
			className={cn("worn-look", className)}
			data-state={state}
		>
			{state === "ready" ? null : (
				<span className="worn-look-fallback" {...(button ? named : {})}>
					{fallback ?? <ClassPicture player={models.player} />}
				</span>
			)}
			<span className="worn-look-stage" ref={stage} />
			{button ? (
				<ShowIn3dButton className={buttonClassName} onClick={show} />
			) : null}
		</span>
	);
}

/** The class icon of a player model, for figures given no picture. */
function ClassPicture({ player }: { player: string }) {
	const tfClass = classOfModelUrl(player);
	return tfClass ? (
		<span className="grid place-items-center">
			<ClassIcon className="size-12" onDark tfClass={tfClass} />
		</span>
	) : null;
}

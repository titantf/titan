"use client";

import { cn } from "@hype/ui/lib/utils";
import { type ReactNode, useEffect, useRef, useState } from "react";

import { ShowIn3dButton } from "@/components/site/show-in-3d";
import { useStill3d } from "@/hooks/use-lite";
import { prefersReducedMotion } from "@/lib/a11y";
import { drawsFast } from "@/lib/watch-speed";
import { type BadgeKey, badgeModelUrl, badgeNumberText } from "./badge-keys";
import { type BadgeFace, EMBLEM_BOX } from "./badge-paint";
import type { LiveBadge } from "./badge-runtime";
import type { TrophyPlaque } from "./trophy-kit";

/** A rank medal's face, its emblem as SVG markup (see `emblemMarkup`). */
export type Badge3DFace = Omit<BadgeFace, "emblem"> & { emblem?: string };

/** What a trophy's plate says, the guild's emblem as SVG markup. */
export type Badge3DPlaque = Omit<TrophyPlaque, "emblem"> & { emblem?: string };

export interface Badge3DProps {
	/** The model (`extras.badge`): build it with the helpers in badge-keys.ts. */
	badgeKey: BadgeKey | null;
	/**
	 * Rest still and move only under the pointer: for a grid of many badges,
	 * so a page of them draws once instead of 30 times a second.
	 */
	calm?: boolean;
	/** The text on a legacy medal's clasp: the Titan 2 enlist year or "TITAN 3". */
	clasp?: string | number | null;
	className?: string;
	/** A season rank medal's face: place, metal inks, ring words, emblem. */
	face?: Badge3DFace | null;
	/**
	 * The 2D badge. It is drawn first, sets the box, keeps the accessible name,
	 * and stays when 3D can't be drawn (no WebGL, data saver, no model).
	 */
	fallback: ReactNode;
	/** How much of the box the model fills, 0 to 1. */
	fit?: number;
	/** Dragging turns it all the way round (a full-screen view). */
	interactive?: boolean;
	/** The level shown on the badge (formatted as the 2D badge does). */
	number?: number | string | null;
	/** The number's outline colour. */
	numberOutline?: string;
	/** A guild trophy's engraving. */
	plaque?: Badge3DPlaque | null;
	/**
	 * The season colour for the parts painted with it: any CSS colour, or a
	 * custom property as `var(--level-season-a)` (read where the badge is).
	 * Leave it out for the model's own (the standard blue, Christmas green).
	 */
	seasonColor?: string | null;
}

/** 3D may load at all: not with data saver on. */
function mayLoad(): boolean {
	const { connection } = navigator as Navigator & {
		connection?: { saveData?: boolean };
	};
	return connection?.saveData !== true;
}

/** Hold still: reduced motion or the site's Quiet look. */
function holdStill(): boolean {
	return (
		prefersReducedMotion() ||
		document.documentElement.hasAttribute("data-quiet")
	);
}

const CSS_VAR = /^var\((--[\w-]+)\)$/;

/** A CSS colour, its `var(--x)` read off `el`. */
function resolveColor(css: string | null | undefined, el: Element) {
	const name = css?.match(CSS_VAR)?.[1];
	return name ? getComputedStyle(el).getPropertyValue(name).trim() : css;
}

/** SVG markup as a picture, for the face's emblem. */
function svgImage(markup: string): Promise<HTMLImageElement | null> {
	return new Promise((resolve) => {
		const img = new Image();
		img.onload = () => resolve(img);
		img.onerror = () => resolve(null);
		img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`;
	});
}

/** An SVG fragment (the 2D emblem's paths) as a standalone emblem picture. */
export function emblemMarkup(inner: string): string {
	const half = EMBLEM_BOX / 2;
	return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-half} ${-half} ${EMBLEM_BOX} ${EMBLEM_BOX}" width="${EMBLEM_BOX * 8}" height="${EMBLEM_BOX * 8}">${inner}</svg>`;
}

/** Device pixels for a box, at most 2x. */
const devicePx = (css: number) =>
	Math.max(1, Math.round(css * Math.min(window.devicePixelRatio || 1, 2)));

/** Radians a drag turns per CSS px. */
const DRAG_TURN = 0.012;

/**
 * A badge or medal in 3D (titan#450): the model for `badgeKey`, lit like
 * metal and enamel, swaying slowly and leaning toward the pointer, with the
 * site's number, season colour, rank face or clasp year on it.
 *
 * The 2D `fallback` renders first and holds the layout; the 3D one fades in
 * over it once it is on screen and drawn. Every 3D badge on a page shares
 * one WebGL context (badge-runtime.ts), and three.js loads only after the
 * page is idle and a badge is visible. Reduced motion or the Quiet look:
 * one still 3D frame. Data saver, no WebGL or a model that won't load: the
 * 2D badge stays, and without a graphics card only a full view is 3D. In low performance mode it stays too; a full view
 * (`interactive`) then has a button for the 3D one.
 */
export function Badge3D({
	badgeKey,
	calm = false,
	className,
	clasp,
	face,
	fallback,
	fit,
	interactive = false,
	number,
	numberOutline,
	plaque,
	seasonColor,
}: Badge3DProps) {
	const boxRef = useRef<HTMLSpanElement>(null);
	const canvasRef = useRef<HTMLCanvasElement>(null);
	const badgeRef = useRef<LiveBadge | null>(null);
	const drag = useRef<{ id: number; x: number; y: number } | null>(null);
	const { hold, offer, show } = useStill3d();
	const [live, setLive] = useState(false);
	const url = badgeModelUrl(badgeKey);
	const shown =
		typeof number === "number" ? badgeNumberText(number) : (number ?? null);
	const claspText = clasp === null || clasp === undefined ? null : `${clasp}`;
	const faceKey = face ? JSON.stringify(face) : "";
	const plaqueKey = plaque ? JSON.stringify(plaque) : "";

	useEffect(() => {
		const box = boxRef.current;
		const canvas = canvasRef.current;
		if (hold || !(box && canvas && url && mayLoad())) {
			return;
		}
		const faceLook: Badge3DFace | null = faceKey ? JSON.parse(faceKey) : null;
		const engraved: Badge3DPlaque | null = plaqueKey
			? JSON.parse(plaqueKey)
			: null;
		let badge: LiveBadge | null = null;
		let begun = false;
		let cancelled = false;
		let near = false;
		const observers: { disconnect: () => void }[] = [];
		const begin = async () => {
			// A full view is worth the wait; the badges of a page are not.
			if (!(interactive || drawsFast())) {
				return;
			}
			const styles = getComputedStyle(box);
			const family =
				styles.getPropertyValue("--font-display").trim() ||
				"system-ui, sans-serif";
			await document.fonts?.load(`800 20px ${family}`).catch(() => null);
			const drawn = faceLook?.emblem ?? engraved?.emblem;
			const emblem = drawn ? await svgImage(drawn) : null;
			// Not in the page's first load; without it the 2D badge stays.
			const runtime = await import("./badge-runtime").catch(() => null);
			const rect = box.getBoundingClientRect();
			if (!runtime || cancelled || rect.width === 0 || rect.height === 0) {
				return;
			}
			badge = runtime.addLiveBadge(canvas, {
				calm,
				fit,
				h: devicePx(rect.height),
				look: {
					clasp: claspText,
					face: faceLook ? { ...faceLook, emblem } : null,
					font: { family },
					number: shown,
					numberOutline,
					plaque: engraved ? { ...engraved, emblem } : null,
					seasonColor: resolveColor(seasonColor, box),
					url,
				},
				onFail: () => setLive(false),
				onFirstFrame: () => setLive(true),
				still: holdStill(),
				w: devicePx(rect.width),
			});
			badgeRef.current = badge;
			badge.setVisible(near);
			const sized = new ResizeObserver(() => {
				const r = box.getBoundingClientRect();
				if (r.width > 0 && r.height > 0) {
					badge?.resize(devicePx(r.width), devicePx(r.height));
				}
			});
			sized.observe(box);
			observers.push(sized);
		};
		// Nothing is read or made for a badge until it is near the screen.
		const watch = () => {
			const seen = new IntersectionObserver(
				(list) => {
					near = list.at(-1)?.isIntersecting === true;
					badge?.setVisible(near);
					if (near && !begun) {
						begun = true;
						begin();
					}
				},
				{ rootMargin: "120px" }
			);
			seen.observe(box);
			observers.push(seen);
		};
		const hasIdle = "requestIdleCallback" in window;
		const idle = hasIdle
			? window.requestIdleCallback(watch, { timeout: 2500 })
			: window.setTimeout(watch, 1200);
		return () => {
			cancelled = true;
			if (hasIdle) {
				window.cancelIdleCallback(idle);
			} else {
				window.clearTimeout(idle);
			}
			for (const o of observers) {
				o.disconnect();
			}
			badge?.stop();
			badgeRef.current = null;
			setLive(false);
		};
	}, [
		hold,
		url,
		shown,
		claspText,
		faceKey,
		plaqueKey,
		fit,
		numberOutline,
		seasonColor,
		calm,
		interactive,
	]);

	return (
		<span
			className={cn(
				"relative inline-flex shrink-0",
				// A finger moving up or down scrolls the page; sideways turns it.
				interactive && live && "cursor-grab touch-pan-y active:cursor-grabbing",
				className
			)}
			data-badge-3d={live ? "live" : "flat"}
			onPointerCancel={() => {
				drag.current = null;
			}}
			onPointerDown={(e) => {
				if (!(interactive && live)) {
					return;
				}
				drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
				e.currentTarget.setPointerCapture(e.pointerId);
				badgeRef.current?.setPointer(null);
			}}
			onPointerLeave={() => badgeRef.current?.setPointer(null)}
			onPointerMove={(e) => {
				const held = drag.current;
				if (held && held.id === e.pointerId) {
					badgeRef.current?.turn(
						(e.clientX - held.x) * DRAG_TURN,
						(e.clientY - held.y) * DRAG_TURN
					);
					held.x = e.clientX;
					held.y = e.clientY;
					return;
				}
				// Touch has no hover: only a mouse or pen leans it.
				if (e.pointerType === "touch") {
					return;
				}
				const r = e.currentTarget.getBoundingClientRect();
				badgeRef.current?.setPointer({
					x: ((e.clientX - r.left) / r.width) * 2 - 1,
					y: ((e.clientY - r.top) / r.height) * 2 - 1,
				});
			}}
			onPointerUp={() => {
				drag.current = null;
			}}
			ref={boxRef}
		>
			<span
				className={cn(
					"inline-flex transition-opacity duration-300",
					live && "opacity-0"
				)}
			>
				{fallback}
			</span>
			{hold || !url ? null : (
				// No size, so no memory, until the first 3D frame (badge-runtime.ts).
				<canvas
					aria-hidden
					className={cn(
						"pointer-events-none absolute inset-0 size-full opacity-0 transition-opacity duration-300",
						live && "opacity-100"
					)}
					height={0}
					ref={canvasRef}
					width={0}
				/>
			)}
			{interactive && offer && url ? (
				<ShowIn3dButton
					className="inset-x-0 top-auto -bottom-2"
					onClick={show}
				/>
			) : null}
		</span>
	);
}

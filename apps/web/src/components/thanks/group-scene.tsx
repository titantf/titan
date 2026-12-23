"use client";

// "View in 3D" on /thanks (#1354, #1471): the group photo's own scene, live,
// over the ready-made picture (group-photo.tsx, which loads this module on the
// press). The front rows are real TF2 mercs in what they wore on our servers
// that night; everyone behind them is a light copy of their class. All the
// looks come with this module (looks.json), so nobody's look is asked for.
//
// Names: the nearest head to the pointer, the one picked in the name list and
// anyone cheering show theirs; a tap or click cheers. A sideways drag turns
// the camera a little. It shows once everyone is in, and draws only while on
// screen in a visible tab. Reduced motion and the Quiet look: no sway, snow
// or cheering on its own. When it fails, or is too slow to load or to draw,
// the page goes back to the picture.

import { hasWebGL, type ItemPick } from "@hype/tf-stage";
import { cn } from "@hype/ui/lib/utils";
import { type PointerEvent, type RefObject, useEffect, useRef } from "react";

import { prefersReducedMotion } from "@/lib/a11y";

import { inLanes } from "./dressing";
import {
	createGroupWorld,
	type GroupWorld,
	type Guest,
	type Head,
} from "./group-world";
import { type GatheringGuest, GUESTS, guestKey } from "./guests";
import looks from "./looks.json";
import { PHOTO_CLASSES } from "./photo-spots";

/** Why the page went back to the picture. */
export type SceneProblem = "broken" | "slow";

export interface GroupSceneProps {
	/** Set to a function that makes a guest cheer, for the name list. */
	cheerRef: RefObject<((key: string) => void) | null>;
	/** The guest picked in the name list: their name shows. */
	focus: string | null;
	/** Everyone is in: the scene shows. */
	live: boolean;
	/** The name over a guest's head, the same as in the list. */
	nameOf: (guest: GatheringGuest) => string;
	onFail: (why: SceneProblem) => void;
	onFocus: (key: string | null) => void;
	/** Told how much of the group is in, from 0 to 1. */
	onProgress: (share: number) => void;
	onReady: () => void;
}

/** What each guest wears on the picture, in the order of guests.ts: three
 * numbers an item (definition index, paint, style; -1 for none). */
const WORN: readonly (readonly number[])[] = looks.cosmetics;
/** Guests in full detail, at the front; the rest are light copies. */
const DETAILED = 16;
/** Mercs stood up at once. */
const MERC_LANES = 4;
/** How near (CSS px) the pointer must be to a head to show its name. */
const NEAR = 56;
/** A press that moves less than this is a tap, not a drag. */
const TAP = 6;
/** Longer than this (ms) to get everyone in is too slow. */
const LOAD_MS = 45_000;
/** The first frames send everything to the GPU: they do not count. */
const WARM_FRAMES = 20;
/** Then this many must come at this many a second, or it is too slow. */
const JUDGED_FRAMES = 60;
const LEAST_FPS = 14;

function prefersCalm(): boolean {
	return (
		prefersReducedMotion() ||
		document.documentElement.hasAttribute("data-quiet")
	);
}

/** The items of one guest's row of looks.json. */
function itemsOf(row: readonly number[]): ItemPick[] {
	const items: ItemPick[] = [];
	for (let at = 0; at < row.length; at += 3) {
		const [defindex = 0, paint = -1, style = -1] = row.slice(at, at + 3);
		items.push({
			defindex,
			...(paint < 0 ? {} : { paint }),
			...(style < 0 ? {} : { style }),
		});
	}
	return items;
}

/** Everyone as they stand on the picture. */
function everyone(): Guest[] {
	return GUESTS.map((guest, i) => {
		const key = guestKey(guest);
		return {
			cls: PHOTO_CLASSES.get(key) ?? "scout",
			cosmetics: itemsOf(WORN[i] ?? []),
			key,
			team: looks.teams[i] === "blu" ? "blu" : "red",
		};
	});
}

/** Answers true once, when the frames so far came too slowly. */
function createPace(): (now: number) => boolean {
	let frames = 0;
	let from = 0;
	return (now) => {
		frames += 1;
		if (frames === WARM_FRAMES) {
			from = now;
		}
		return (
			frames === WARM_FRAMES + JUDGED_FRAMES &&
			(JUDGED_FRAMES * 1000) / (now - from) < LEAST_FPS
		);
	};
}

export function GroupScene({
	cheerRef,
	focus,
	live,
	nameOf,
	onFail,
	onFocus,
	onProgress,
	onReady,
}: GroupSceneProps) {
	const canvasRef = useRef<HTMLCanvasElement>(null);
	const tags = useRef(new Map<string, HTMLSpanElement>());
	const pointer = useRef<{ x: number; y: number } | null>(null);
	const worldRef = useRef<GroupWorld | null>(null);
	const headsRef = useRef<readonly Head[]>([]);
	const latest = useRef({ focus, onFail, onFocus, onProgress, onReady });
	latest.current = { focus, onFail, onFocus, onProgress, onReady };

	useEffect(() => {
		const canvas = canvasRef.current;
		if (!canvas) {
			return;
		}
		let world: GroupWorld | null = null;
		let over = false;
		let frameId = 0;
		let onScreen = true;
		let last = performance.now();
		let tooSlow = createPace();
		const calm = prefersCalm();

		const fail = (why: SceneProblem) => {
			if (!over) {
				over = true;
				latest.current.onFail(why);
			}
		};
		const onLost = () => fail("broken");
		const late = setTimeout(() => fail("slow"), LOAD_MS);

		const place = (heads: readonly Head[]) => {
			const near = nearest(heads, pointer.current);
			for (const head of heads) {
				const tag = tags.current.get(head.key);
				if (tag) {
					const on =
						head.shown &&
						(head.cheering ||
							head.key === near ||
							head.key === latest.current.focus);
					tag.dataset.on = on ? "true" : "false";
					tag.style.transform = `translate(${head.x}px, ${head.y}px) translate(-50%, -100%)`;
				}
			}
		};
		const draw = (now: number) => {
			frameId = 0;
			if (!world || over) {
				return;
			}
			const dt = Math.min(0.1, (now - last) / 1000);
			last = now;
			try {
				headsRef.current = world.frame(dt, calm);
			} catch {
				fail("broken");
				return;
			}
			place(headsRef.current);
			if (tooSlow(now)) {
				fail("slow");
				return;
			}
			frameId = requestAnimationFrame(draw);
		};
		const wake = () => {
			if (!frameId && onScreen && document.visibilityState === "visible") {
				last = performance.now();
				// Time away is not slowness.
				tooSlow = createPace();
				frameId = requestAnimationFrame(draw);
			}
		};
		const sleep = () => {
			cancelAnimationFrame(frameId);
			frameId = 0;
		};

		const resizer = new ResizeObserver(([entry]) => {
			if (entry) {
				world?.resize(entry.contentRect.width, entry.contentRect.height);
			}
		});
		const seen = new IntersectionObserver(([entry]) => {
			onScreen = entry?.isIntersecting === true;
			if (!onScreen) {
				sleep();
			} else if (worldRef.current) {
				wake();
			}
		});
		const onVisibility = () => {
			if (document.visibilityState !== "visible") {
				sleep();
			} else if (worldRef.current) {
				wake();
			}
		};

		const gather = async () => {
			if (!hasWebGL()) {
				fail("broken");
				return;
			}
			const guests = everyone();
			const made = await createGroupWorld(canvas, guests, DETAILED);
			if (over) {
				made.dispose();
				return;
			}
			world = made;
			let stood = 0;
			const onStood = (count: number) => {
				stood += count;
				if (!over) {
					latest.current.onProgress(stood / guests.length);
				}
			};
			await Promise.all([
				made.fill(onStood),
				inLanes(
					guests.filter(({ key }) => made.front.has(key)),
					MERC_LANES,
					async (guest) => {
						if (!over) {
							await made.add(guest);
							onStood(1);
						}
					}
				),
			]);
			if (over) {
				return;
			}
			clearTimeout(late);
			worldRef.current = made;
			cheerRef.current = made.cheer;
			resizer.observe(canvas);
			seen.observe(canvas);
			document.addEventListener("visibilitychange", onVisibility);
			latest.current.onReady();
			wake();
		};
		canvas.addEventListener("webglcontextlost", onLost);
		gather().catch(() => fail("broken"));

		return () => {
			over = true;
			clearTimeout(late);
			sleep();
			canvas.removeEventListener("webglcontextlost", onLost);
			document.removeEventListener("visibilitychange", onVisibility);
			resizer.disconnect();
			seen.disconnect();
			cheerRef.current = null;
			worldRef.current = null;
			headsRef.current = [];
			world?.dispose();
			world = null;
		};
	}, [cheerRef]);

	// Pointer: hover shows the nearest name, a tap cheers him, a drag turns.
	const press = useRef<{ x: number; y: number; last: number } | null>(null);
	const local = (event: PointerEvent<HTMLCanvasElement>) => {
		const rect = event.currentTarget.getBoundingClientRect();
		return { x: event.clientX - rect.left, y: event.clientY - rect.top };
	};

	return (
		<>
			<canvas
				aria-label={`The 2026 Gathering group photo in 3D: ${GUESTS.length} guests as TF2 mercs. Every name is in the list below.`}
				className={cn("thx-canvas", live && "thx-canvas--live")}
				onPointerCancel={() => {
					press.current = null;
				}}
				onPointerDown={(event) => {
					const at = local(event);
					press.current = { ...at, last: at.x };
					event.currentTarget.setPointerCapture(event.pointerId);
				}}
				onPointerLeave={() => {
					pointer.current = null;
				}}
				onPointerMove={(event) => {
					const at = local(event);
					pointer.current = at;
					const held = press.current;
					if (held && Math.abs(at.x - held.x) > TAP) {
						worldRef.current?.drag(at.x - held.last);
						held.last = at.x;
					}
				}}
				onPointerUp={(event) => {
					const held = press.current;
					press.current = null;
					const at = local(event);
					if (held && Math.abs(at.x - held.x) <= TAP) {
						const key = nearest(headsRef.current, at);
						if (key) {
							cheerRef.current?.(key);
							latest.current.onFocus(key);
						}
					}
				}}
				ref={canvasRef}
			/>
			<div aria-hidden="true" className="thx-tags">
				{GUESTS.map((guest) => {
					const key = guestKey(guest);
					return (
						<span
							className="thx-tag"
							data-on="false"
							key={key}
							ref={(element) => {
								if (element) {
									tags.current.set(key, element);
								} else {
									tags.current.delete(key);
								}
							}}
						>
							{nameOf(guest)}
						</span>
					);
				})}
			</div>
		</>
	);
}

/** The key of the head nearest `at`, within NEAR pixels. */
function nearest(
	heads: readonly Head[],
	at: { x: number; y: number } | null
): string | null {
	if (!at) {
		return null;
	}
	let best: string | null = null;
	let gap = NEAR;
	for (const head of heads) {
		if (!head.shown) {
			continue;
		}
		const away = Math.hypot(head.x - at.x, head.y - at.y);
		if (away < gap) {
			gap = away;
			best = head.key;
		}
	}
	return best;
}

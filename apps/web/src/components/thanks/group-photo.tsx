"use client";

// The 2026 Gathering's group photo (#1354, #1471): a ready-made picture of
// everyone, shot from our own 3D scene (apps/web/scripts/thanks-photo), so
// opening the page loads no 3D code, no models and nobody's look. Pointing at
// or tapping someone shows their name; the guest picked here or in the name
// list is lit up while the rest of the photo dims.
//
// "View in 3D" (devices that can take it) loads group-scene.tsx on the press
// and shows it over the picture once everyone is in. If it fails or is too
// slow, the picture is still there.

import { Button } from "@hype/ui/components/button";
import { BoxIcon, ImageIcon } from "lucide-react";
import {
	type ComponentType,
	type CSSProperties,
	type PointerEvent,
	type RefObject,
	useEffect,
	useRef,
	useState,
} from "react";

import { prefersDataSaver } from "@/components/core/coin/coin-3d";

import type { GroupSceneProps, SceneProblem } from "./group-scene";
import { type GatheringGuest, GUESTS, guestKey } from "./guests";
import { guestAt, SPOTS } from "./photo-spots";

/** Changes with the picture, so no browser keeps an old one. */
const SHOT = "1";
const src = (name: string) => `/art/thanks/group-${name}?v=${SHOT}`;
/** Kept with the shapes in thanks.css: the wide picture from 40rem up. */
const WIDE = "(min-width: 40rem)";
const WIDE_SIZES = "(min-width: 90rem) 80rem, 92vw";

/** 3D needs this much memory (GB; the browser tells at most 8)... */
const MEMORY = 8;
/** ...and this many processor threads. */
const THREADS = 4;

const PROBLEMS: Readonly<Record<SceneProblem, string>> = {
	broken: "3D did not load here, so this is the photo.",
	slow: "3D runs too slowly here, so this is the photo.",
};

/** Whether to offer 3D, without loading any of it or asking for a WebGL
 * context. A browser that does not tell its memory (Safari, Firefox) counts
 * with a mouse: a computer, not a phone. */
function canTake3d(): boolean {
	const { deviceMemory, hardwareConcurrency } = navigator as Navigator & {
		deviceMemory?: number;
	};
	const roomy =
		deviceMemory === undefined
			? window.matchMedia("(hover: hover) and (pointer: fine)").matches
			: deviceMemory >= MEMORY;
	return (
		roomy &&
		hardwareConcurrency >= THREADS &&
		"WebGL2RenderingContext" in window &&
		!prefersDataSaver()
	);
}

/** A guest's place on both pictures, for thanks.css to pick from. */
function spotStyle(key: string): CSSProperties {
	const wide = SPOTS.desktop.get(key);
	const upright = SPOTS.phone.get(key);
	return {
		"--phone-tall": upright?.tall,
		"--phone-x": upright?.x,
		"--phone-y": upright?.y,
		"--wide-tall": wide?.tall,
		"--wide-x": wide?.x,
		"--wide-y": wide?.y,
	} as CSSProperties;
}

export function GroupPhoto({
	cheerRef,
	focus,
	live,
	nameOf,
	onFocus,
	onLive,
	stageRef,
}: {
	/** Set to a function that makes a guest cheer while the 3D view is on. */
	cheerRef: RefObject<((key: string) => void) | null>;
	/** The guest picked on the photo or in the name list. */
	focus: string | null;
	/** The 3D view is on. */
	live: boolean;
	/** The name shown for a guest, the same as in the list. */
	nameOf: (guest: GatheringGuest) => string;
	onFocus: (key: string | null) => void;
	onLive: (live: boolean) => void;
	stageRef: RefObject<HTMLDivElement | null>;
}) {
	const [pointed, setPointed] = useState<string | null>(null);
	const [offered, setOffered] = useState(false);
	const [asked, setAsked] = useState(false);
	const [Scene, setScene] = useState<ComponentType<GroupSceneProps> | null>(
		null
	);
	const [problem, setProblem] = useState<SceneProblem | null>(null);
	/** How much of the 3D group is in, from 0 to 1. */
	const [share, setShare] = useState(0);

	useEffect(() => setOffered(canTake3d()), []);

	const wanted = useRef(false);
	const close = (why: SceneProblem | null) => {
		wanted.current = false;
		setAsked(false);
		setScene(null);
		setProblem(why);
		onLive(false);
	};
	const open = async () => {
		setProblem(null);
		setShare(0);
		wanted.current = true;
		setAsked(true);
		try {
			const { GroupScene } = await import("./group-scene");
			// biome-ignore lint/suspicious/noUnnecessaryConditions: false once they went back to the photo while it loaded
			setScene(() => (wanted.current ? GroupScene : null));
		} catch {
			if (wanted.current) {
				close("broken");
			}
		}
	};

	const under = (event: PointerEvent<HTMLElement>) => {
		const box = event.currentTarget.getBoundingClientRect();
		return guestAt(
			{ x: event.clientX - box.left, y: event.clientY - box.top },
			box
		);
	};
	let note: string | null = null;
	if (problem) {
		note = PROBLEMS[problem];
	} else if (asked && !live) {
		note = `Loading 3D, ${Math.round(share * 100)}%`;
	}
	const named = GUESTS.filter((guest) => {
		const key = guestKey(guest);
		return key === focus || key === pointed;
	});

	return (
		<div className="thx-stage" ref={stageRef}>
			<div
				className="thx-photo"
				onPointerLeave={() => setPointed(null)}
				onPointerMove={(event) => {
					if (event.pointerType === "mouse") {
						setPointed(under(event));
					}
				}}
				onPointerUp={(event) => onFocus(under(event))}
			>
				<picture>
					<source
						media={WIDE}
						sizes={WIDE_SIZES}
						srcSet={`${src("desktop-small.avif")} 1280w, ${src("desktop.avif")} 2560w`}
						type="image/avif"
					/>
					<source
						media={WIDE}
						sizes={WIDE_SIZES}
						srcSet={`${src("desktop-small.webp")} 1280w, ${src("desktop.webp")} 2560w`}
						type="image/webp"
					/>
					<source
						sizes="92vw"
						srcSet={`${src("phone-small.avif")} 780w, ${src("phone.avif")} 1200w`}
						type="image/avif"
					/>
					<img
						alt={`The 2026 Gathering group photo: ${GUESTS.length} guests as TF2 mercs on a snowy night. Every name is in the list below.`}
						decoding="async"
						draggable={false}
						fetchPriority="high"
						height={1500}
						sizes="92vw"
						src={src("phone-small.webp")}
						srcSet={`${src("phone-small.webp")} 780w, ${src("phone.webp")} 1200w`}
						width={1200}
					/>
				</picture>
			</div>
			{live ? null : (
				<div aria-hidden="true" className="thx-tags">
					<div
						className="thx-spot"
						data-on={focus !== null}
						style={focus ? spotStyle(focus) : undefined}
					/>
					{named.map((guest) => {
						const key = guestKey(guest);
						return (
							<span
								className="thx-tag thx-tag--photo"
								data-on="true"
								key={key}
								style={spotStyle(key)}
							>
								{nameOf(guest)}
							</span>
						);
					})}
				</div>
			)}
			{Scene ? (
				<Scene
					cheerRef={cheerRef}
					focus={focus}
					live={live}
					nameOf={nameOf}
					onFail={close}
					onFocus={onFocus}
					onProgress={setShare}
					onReady={() => onLive(true)}
				/>
			) : null}
			{offered ? (
				<div className="thx-stage-bar">
					{note ? <p className="thx-stage-note">{note}</p> : null}
					<Button
						className="thx-stage-button"
						onClick={() => (asked ? close(null) : open())}
						size="lg"
						variant="ghost"
					>
						{asked ? (
							<ImageIcon aria-hidden="true" />
						) : (
							<BoxIcon aria-hidden="true" />
						)}
						{asked ? "Back to the photo" : "View in 3D"}
					</Button>
				</div>
			) : null}
		</div>
	);
}

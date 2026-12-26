"use client";

// The scene of a living profile theme (#1782, #1836): pictures in layers that
// shift with the pointer (with scrolling on a phone), and what happens between
// them: a rocket that takes off, or a train that crosses its trestle. What
// moves is one act for each theme (living-<name>.ts), loaded only when the
// scene may move; the look is in flair-theme-living.css. Until then, and with
// reduced motion or low performance mode, the theme's still picture shows
// instead.
import { cn } from "@hype/ui/lib/utils";
import {
	type CSSProperties,
	type ReactNode,
	useEffect,
	useRef,
	useSyncExternalStore,
} from "react";

import { useOnScreen } from "@/hooks/use-on-screen";
import { prefersReducedMotion, subscribeReducedMotion } from "@/lib/a11y";

import type { LivingShow } from "./living-stage";

type Point = readonly [x: number, y: number];

/** Where a clock's middle, its 3 o'clock and its 12 o'clock are. */
type ClockSpot = readonly [middle: Point, three: Point, twelve: Point];

/** One view of a scene: the size its layers are drawn at, and its clock. */
interface LivingView {
	clock?: ClockSpot;
	size: Point;
}

interface LivingTheme {
	banner: LivingView;
	/** Its show is drawn in front of the land. Without: behind it. */
	front?: true;
	page: LivingView;
	/** Loads what happens in the scene. */
	show: () => Promise<{
		createLivingShow: (
			root: HTMLElement,
			view: { banner: boolean }
		) => LivingShow;
	}>;
}

/** A scene of the usual size whose act is drawn in front of its land. */
const onLand = (show: LivingTheme["show"]): LivingTheme => ({
	banner: { size: [1728, 432] },
	front: true,
	page: { size: [2073, 1296] },
	show,
});

/** The themes with a living scene, by slug. */
export const LIVING_VIEWS: Readonly<Record<string, LivingTheme>> = {
	"carrier-down": onLand(() => import("./living-carrier")),
	"casino-night": onLand(() => import("./living-casino")),
	doomsday: onLand(() => import("./living-launch")),
	"badwater-sundown": onLand(() => import("./living-badwater")),
	"deep-sea-lab": onLand(() => import("./living-deepsea")),
	"dodgeball-court": onLand(() => import("./living-dodgeball")),
	"dovecote-surgery": onLand(() => import("./living-dovecote")),
	"egypt-sandstorm": onLand(() => import("./living-egypt")),
	"engineer-workshop": onLand(() => import("./living-workshop")),
	eyeaduct: onLand(() => import("./living-eyeaduct")),
	"gray-mann-factory": onLand(() => import("./living-factory")),
	helltower: onLand(() => import("./living-helltower")),
	hydro: onLand(() => import("./living-hydro")),
	"lantern-creek": onLand(() => import("./living-lantern-creek")),
	"mann-co-warehouse": onLand(() => import("./living-warehouse")),
	"mannhattan-siege": onLand(() => import("./living-siege")),
	"mercenary-park": onLand(() => import("./living-mercenary")),
	midnight: {
		banner: {
			clock: [
				[1023.1, 143.8],
				[1073.7, 136.7],
				[1022.4, 82.4],
			],
			size: [1728, 432],
		},
		page: {
			clock: [
				[1126, 382.8],
				[1181.8, 375.4],
				[1126, 317.6],
			],
			size: [2073, 1296],
		},
		show: () => import("./living-show"),
	},
	pyroland: onLand(() => import("./living-pyroland")),
	sawmill: onLand(() => import("./living-sawmill")),
	"skull-island": onLand(() => import("./living-skull")),
	"smissmas-eve": onLand(() => import("./living-smissmas")),
	"space-base": onLand(() => import("./living-space-base")),
	"spy-rooftop": onLand(() => import("./living-rooftop")),
};

/** The layers behind the land and the ones in front of it. */
const AIR = new Set(["sky", "far"]);
const FRONT = /^(?:cloud|near|snow)(?:-|$)/;

const HOURS = Array.from({ length: 12 }, (_, hour) => hour * 30);

/** A clock on the wall, drawn on a circle of radius 1 laid onto the picture. */
function Clock({ at, size }: { at: ClockSpot; size: Point }) {
	const [[x, y], [rightX, rightY], [topX, topY]] = at;
	const lay = [rightX - x, rightY - y, x - topX, y - topY, x, y].join(" ");
	return (
		<svg
			aria-hidden="true"
			className="living-clock size-full"
			focusable="false"
			viewBox={`0 0 ${size[0]} ${size[1]}`}
		>
			<g transform={`matrix(${lay})`}>
				<circle className="living-clock-rim" r="1" />
				<circle className="living-clock-dial" r="0.86" />
				{HOURS.map((turn) => (
					<rect
						className="living-clock-ink"
						height={turn % 90 === 0 ? 0.2 : 0.12}
						key={turn}
						transform={`rotate(${turn})`}
						width="0.08"
						x="-0.04"
						y="-0.8"
					/>
				))}
				<path
					className="living-clock-ink living-clock-hour"
					d="M-.07 .14 -.05-.44 0-.52 .05-.44 .07 .14Z"
				/>
				<path
					className="living-clock-ink living-clock-minute"
					d="M-.05 .18-.03-.66 0-.74 .03-.66 .05 .18Z"
				/>
				<circle className="living-clock-pin" r="0.08" />
			</g>
		</svg>
	);
}

const still = () => true;

export function LivingScene({
	banner = false,
	layer,
	layers,
	slug,
}: {
	banner?: boolean;
	/** Draws one layer of the theme by its name (theme-scene.tsx). */
	layer: (name: string) => ReactNode;
	layers: readonly string[];
	slug: string;
}) {
	const show = useRef<LivingShow | null>(null);
	const { onScreen, ref: root } = useOnScreen<HTMLSpanElement>();
	const calm = useSyncExternalStore(
		subscribeReducedMotion,
		prefersReducedMotion,
		still
	);

	const theme = LIVING_VIEWS[slug];

	useEffect(() => {
		const node = root.current;
		if (calm || !(onScreen && node && theme)) {
			return;
		}
		let left = false;
		const play = async () => {
			const { createLivingShow } = await theme.show();
			if (left) {
				return;
			}
			show.current ??= createLivingShow(node, { banner });
			show.current.play();
		};
		// The still picture stays when the show cannot load.
		play().catch(() => undefined);
		return () => {
			left = true;
			show.current?.pause();
		};
	}, [banner, calm, onScreen, root, theme]);

	if (!theme) {
		return null;
	}
	const { clock, size } = theme[banner ? "banner" : "page"];
	const [width, height] = size;
	const canvas = <canvas className="living-sky" />;
	const behind = theme.front ? null : canvas;
	const inFront = theme.front ? canvas : null;
	const land = layers.filter((name) => !(AIR.has(name) || FRONT.test(name)));
	return (
		<span className="living" ref={root}>
			<span
				className={cn("living-stage", `living-stage--${slug}`)}
				style={{ "--living-ratio": width / height } as CSSProperties}
			>
				{layers.includes("sky") ? layer("sky") : null}
				{behind}
				{layers.includes("far") ? layer("far") : null}
				<span className="living-land">
					{land.map(layer)}
					{clock ? <Clock at={clock} size={size} /> : null}
					{inFront}
				</span>
				{layers.filter((name) => FRONT.test(name)).map(layer)}
			</span>
		</span>
	);
}

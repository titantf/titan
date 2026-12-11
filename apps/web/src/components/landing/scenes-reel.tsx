"use client";

import { cn } from "@hype/ui/lib/utils";
import { PauseIcon, PlayIcon } from "lucide-react";
import type { Route } from "next";
import { useState } from "react";

import { DISPLAY, KICKER, Print, TextLink } from "./parts";

interface Scene {
	alt: string;
	/** Shown under the print: only titles the makers gave their pictures. */
	caption?: string;
	/** File in /public/landing/scenes (960 x 540 WebP). */
	file: string;
}

/**
 * Fourteen pictures from the community wall (the old weare.titan.tf), picked
 * by hand: artwork without the game's HUD, chat or player names in it.
 */
const TOP: Scene[] = [
	{
		alt: "A crowd of mercenaries gathered at night under a full moon, between two street lamps.",
		caption: "The Veterans",
		file: "veterans",
	},
	{
		alt: "The Engineer in a hard hat, leaning on a crate with a bottle in his hand.",
		file: "engineer",
	},
	{
		alt: "Mercenaries in Halloween costumes walking through flames, with a pumpkin-headed skeleton and a giant eye behind them.",
		caption: "Halloween",
		file: "halloween",
	},
	{
		alt: "The Scout pointing ahead, a baseball bat in his other hand.",
		file: "scout",
	},
	{
		alt: "Three mercenaries in winter outfits, one in a Santa hat, posing in pink light.",
		file: "winter-trio",
	},
	{
		alt: "A line-up of mercenaries with their weapons against a concrete wall.",
		file: "line-up",
	},
	{
		alt: "A group of masked mercenaries in Santa hats gathered around a glowing machine.",
		caption: "EXcitement Scrapped",
		file: "excitement",
	},
];

const BOTTOM: Scene[] = [
	{
		alt: "Mercenaries sitting and lying around on wooden bleachers.",
		file: "bleachers",
	},
	{
		alt: "The Heavy with his arms crossed and a belt of bullets over his shoulder.",
		file: "heavy",
	},
	{
		alt: "Six mercenaries in blue and red winter outfits posing on an ammunition crate in purple light.",
		file: "ammo-crate",
	},
	{
		alt: "The Sniper holding up a jar and smiling at it.",
		file: "sniper",
	},
	{
		alt: "A Christmas tree, presents and stockings by a lit fireplace.",
		file: "fireplace",
	},
	{
		alt: "The Heavy reading a noticeboard with a Movie Night poster pinned to it.",
		file: "noticeboard",
	},
	{
		alt: "A Pyro in a blue hat and suit striking a thinking pose in a kitchen.",
		caption: "Grim EX",
		file: "kitchen",
	},
];

/** Each print hangs a little differently. */
const TILT = [
	"rotate-[-1.5deg]",
	"rotate-[1deg]",
	"rotate-[-0.75deg]",
	"rotate-[1.75deg]",
] as const;

/**
 * One row of prints that slides sideways without end: the list is drawn
 * twice and moves one list width (`.tl-reel`, landing.css). The second copy
 * is hidden from screen readers, and gone when motion is reduced (the row
 * then scrolls by hand).
 */
function Row({ scenes, reverse }: { scenes: Scene[]; reverse?: boolean }) {
	return (
		<div className="tl-reel-row overflow-hidden py-4">
			<div
				className="tl-reel flex w-max"
				data-reverse={reverse ? "" : undefined}
			>
				{[false, true].map((copy) => (
					<ul
						aria-hidden={copy || undefined}
						className="flex shrink-0 items-center"
						data-copy={copy ? "" : undefined}
						key={String(copy)}
					>
						{scenes.map((scene, index) => (
							<li className="pr-4 @2xl:pr-7" key={scene.file}>
								<Print
									alt={copy ? "" : scene.alt}
									caption={scene.caption}
									className={cn("w-[16.5rem] @2xl:w-[22rem]", TILT[index % 4])}
									settle={false}
									sizes="(min-width: 672px) 352px, 264px"
									src={`/landing/scenes/${scene.file}.webp`}
								/>
							</li>
						))}
					</ul>
				))}
			</div>
		</div>
	);
}

/**
 * "This is Titan": community artwork as two rows of pinned prints drifting
 * in opposite directions. Hovering, keyboard focus or the pause button stops
 * them. `wallHref` adds a link to the full picture wall once it has a page.
 */
export function ScenesReel({ wallHref }: { wallHref?: Route }) {
	const [paused, setPaused] = useState(false);
	return (
		<section
			aria-labelledby="scenes-title"
			className="scroll-mt-16 px-3 pt-3 @2xl:px-5 @2xl:pt-5"
			id="scenes"
		>
			<div className="overflow-hidden rounded-[28px] bg-[var(--tl-ink)] pt-7 pb-4 text-[var(--tl-cream)] @2xl:pt-10 @2xl:pb-7">
				<div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-5 px-5 @2xl:px-9">
					<div>
						<p className={KICKER}>
							Made by players <span className="opacity-50">/</span> Since 2017
						</p>
						<h2
							className={cn(
								DISPLAY,
								"mt-3 text-[clamp(2.75rem,11cqw,7rem)] leading-[0.86]"
							)}
							id="scenes-title"
						>
							This is Titan
						</h2>
						<p className="mt-5 max-w-2xl text-[clamp(1.05rem,2.4cqw,1.3rem)] leading-snug font-medium">
							Movie nights, Halloween in the lava, the whole crew on the
							bleachers. Players have sent in 4,273 screenshots and artworks so
							far.
						</p>
					</div>
					<div className="flex flex-wrap items-center gap-3">
						{wallHref ? (
							<TextLink href={wallHref}>See the whole wall</TextLink>
						) : null}
						<button
							aria-pressed={paused}
							className="inline-flex h-12 items-center gap-2 rounded-full border-2 border-current px-5 text-[15px] font-bold transition-colors outline-none hover:bg-current/10 focus-visible:ring-2 focus-visible:ring-current motion-reduce:hidden"
							onClick={() => setPaused((value) => !value)}
							type="button"
						>
							{paused ? (
								<PlayIcon aria-hidden="true" className="size-4" />
							) : (
								<PauseIcon aria-hidden="true" className="size-4" />
							)}
							{paused ? "Play" : "Pause"}
						</button>
					</div>
				</div>
				<div
					className="tl-reel-box mt-4 @2xl:mt-6"
					data-paused={paused ? "" : undefined}
				>
					<Row scenes={TOP} />
					<Row reverse scenes={BOTTOM} />
				</div>
			</div>
		</section>
	);
}

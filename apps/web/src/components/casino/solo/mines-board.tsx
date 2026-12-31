// From beUI's Mines (https://beui.dev/casino/mines), MIT licence:
// ../../beui/LICENSE. Kept: the tiles, how gems and mines come up, the shake,
// the ripple at the end and the sounds. Changed for titan (#6313): the server
// says what is under a tile, so a pressed tile waits for its answer, and the
// drawings and colours are the site's.
"use client";

import { MINES_SIDE, MINES_TILES } from "@hype/contracts/mines-rules";
import { cn } from "@hype/ui/lib/utils";
import { AnimatePresence, motion } from "motion/react";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";

import { EASE_OUT } from "@/components/beui/ease";
import { EXIT, SHAKE } from "@/components/beui/game-parts";
import { createGameSounds } from "@/components/beui/game-sounds";
import { useStaysStill } from "../crash/use-crash";
import {
	faceOf,
	lastOpened,
	type MinesTiles,
	ringFrom,
	type TileFace,
	tileAfterKey,
	tileLabel,
} from "./mines-moves";

export interface MinesBoardProps extends MinesTiles {
	onPick: (tile: number) => void;
	/** The tile that waits for the server. */
	pending: number | null;
	/** Tiles can be opened. */
	playable: boolean;
}

/** Gems and mines come up from a quarter of their size, without a bounce. */
const RISE = { bounce: 0, duration: 0.3, type: "spring" } as const;
const RIPPLE_STEP = 0.025;
/** After a cash-out the found gems swell one after the other. */
const PULSE_STEP = 0.04;
const PULSE_TIME = 0.35;
const TILES = Array.from({ length: MINES_TILES }, (_, tile) => tile);

/** A cut stone: its facets are the same colour, lighter and darker. */
function GemIcon() {
	return (
		<svg
			aria-hidden="true"
			className="size-1/2 fill-current"
			viewBox="0 0 24 24"
		>
			<path d="M6.5 3.5h11L22 9.5 12 21 2 9.5Z" />
			<path className="fill-white/45" d="M6.5 3.5 8.2 9.5H2Z" />
			<path className="fill-white/25" d="M6.5 3.5h11L15.8 9.5H8.2Z" />
			<path className="fill-black/10" d="M17.5 3.5 22 9.5h-6.2Z" />
			<path className="fill-black/20" d="M15.8 9.5H22L12 21Z" />
		</svg>
	);
}

/** A round charge with a cap, a fuse and its spark. */
function MineIcon() {
	return (
		<svg
			aria-hidden="true"
			className="size-1/2 fill-current"
			viewBox="0 0 24 24"
		>
			<circle cx={10.5} cy={14} r={8} />
			<rect
				height={4}
				rx={1}
				transform="rotate(45 16.5 8)"
				width={5}
				x={14}
				y={6}
			/>
			<path
				className="fill-none stroke-current"
				d="M17.6 6.6c1-1.6 2.4-2 3.6-1.2"
				strokeLinecap="round"
				strokeWidth={1.6}
			/>
			<circle className="fill-warning" cx={21.4} cy={4.6} r={1.9} />
			<circle className="fill-white/45" cx={7.8} cy={11.2} r={2} />
		</svg>
	);
}

function tileLook({
	face,
	hit,
	opened,
	playable,
	waits,
}: {
	face: TileFace;
	hit: boolean;
	opened: boolean;
	playable: boolean;
	waits: boolean;
}): string {
	if (hit) {
		return "z-10 bg-destructive/20 text-destructive";
	}
	if (face === "gem") {
		return opened
			? "bg-brand/20 text-brand-text"
			: "bg-tint text-brand-text/45";
	}
	if (face === "mine") {
		return "bg-tint text-destructive/55";
	}
	return cn(
		"bg-tint-strong shadow-[inset_0_1px_0_rgb(255_255_255/0.22),inset_0_-3px_0_rgb(0_0_0/0.16),0_6px_12px_-8px_rgb(0_0_0/0.5)]",
		playable &&
			"cursor-pointer hover:-translate-y-0.5 hover:bg-brand/25 active:scale-[0.96]",
		waits && "scale-[0.96] animate-pulse bg-brand/25"
	);
}

/** Plays what is new on the board; what was there with the page stays silent. */
function useBoardSounds({ gems, hit, layout }: MinesTiles) {
	const [sounds] = useState(createGameSounds);
	const found = gems.length;
	const over = layout !== null;
	const before = useRef({ found, over });
	useEffect(() => {
		const last = before.current;
		before.current = { found, over };
		if (over && !last.over) {
			if (hit === null) {
				sounds.cashOut();
			} else {
				sounds.mine();
			}
		} else if (!over && found > last.found) {
			sounds.gem(found);
		}
	}, [found, hit, over, sounds]);
	return sounds;
}

/** What came up on a tile. */
function Finding({
	face,
	pulseAfter,
	riseAfter,
}: {
	face: "gem" | "mine";
	/** Seconds; null for a tile that does not swell. */
	pulseAfter: number | null;
	riseAfter: number;
}) {
	const still = useStaysStill();
	const pulses = pulseAfter !== null && !still;
	return (
		<motion.span
			animate={{ opacity: 1, scale: pulses ? [1, 1.2, 1] : 1 }}
			aria-hidden="true"
			className="absolute inset-0 grid place-items-center"
			exit={{ opacity: 0, transition: EXIT }}
			initial={still ? { opacity: 0 } : { opacity: 0, scale: 0.25 }}
			transition={
				pulses
					? { delay: pulseAfter, duration: PULSE_TIME, ease: EASE_OUT }
					: { ...RISE, delay: still ? 0 : riseAfter }
			}
		>
			{face === "gem" ? <GemIcon /> : <MineIcon />}
		</motion.span>
	);
}

function MineTile({
	canOpen,
	inTabOrder,
	onFocus,
	onKeyDown,
	onOpen,
	tile,
	tiles,
	waits,
}: {
	canOpen: boolean;
	inTabOrder: boolean;
	onFocus: () => void;
	onKeyDown: (event: KeyboardEvent) => void;
	onOpen: () => void;
	tile: number;
	tiles: MinesTiles;
	waits: boolean;
}) {
	const still = useStaysStill();
	const face = faceOf(tile, tiles);
	const order = tiles.gems.indexOf(tile);
	const hit = tile === tiles.hit;
	const opened = hit || order >= 0;
	const won = tiles.layout !== null && tiles.hit === null;
	const shakes = hit && !still;
	return (
		<motion.button
			animate={shakes ? { x: [0, -5, 5, -3, 3, 0] } : { x: 0 }}
			aria-busy={waits || undefined}
			// Not `disabled`: that would drop the focus of the keyboard.
			aria-disabled={!canOpen}
			aria-label={tileLabel(tile, tiles)}
			className={cn(
				"relative grid aspect-square min-w-0 place-items-center rounded-xl outline-none transition-[translate,scale,background-color] duration-150 ease-out focus-visible:ring-2 focus-visible:ring-ring",
				tileLook({ face, hit, opened, playable: canOpen, waits })
			)}
			initial={false}
			onClick={() => {
				if (canOpen) {
					onOpen();
				}
			}}
			onFocus={onFocus}
			onKeyDown={onKeyDown}
			tabIndex={inTabOrder ? 0 : -1}
			transition={SHAKE}
			type="button"
		>
			{shakes && tiles.layout ? (
				<motion.span
					animate={{ opacity: 0, scale: 1.7 }}
					aria-hidden="true"
					className="pointer-events-none absolute inset-0 rounded-xl bg-destructive"
					initial={{ opacity: 0.5, scale: 1 }}
					transition={{ duration: 0.45, ease: EASE_OUT }}
				/>
			) : null}
			<AnimatePresence initial={false}>
				{face ? (
					<Finding
						face={face}
						key={face}
						pulseAfter={won && order >= 0 ? order * PULSE_STEP : null}
						riseAfter={
							opened ? 0 : ringFrom(lastOpened(tiles), tile) * RIPPLE_STEP
						}
					/>
				) : null}
			</AnimatePresence>
		</motion.button>
	);
}

/** 25 tiles, five by five: press one to see what is under it. */
export function MinesBoard({
	gems,
	hit,
	layout,
	onPick,
	pending,
	playable,
}: MinesBoardProps) {
	const tiles = { gems, hit, layout };
	const sounds = useBoardSounds(tiles);
	const [cursor, setCursor] = useState(Math.floor(MINES_TILES / 2));
	const grid = useRef<HTMLFieldSetElement>(null);

	const move = (event: KeyboardEvent, tile: number) => {
		const next = tileAfterKey(tile, event.key);
		if (next === null) {
			return;
		}
		event.preventDefault();
		setCursor(next);
		grid.current?.querySelectorAll("button")[next]?.focus();
	};

	return (
		<fieldset
			className="mx-auto grid w-full min-w-0 max-w-md grid-cols-5 gap-2 rounded-2xl bg-linear-to-t from-brand/15 to-60% to-transparent bg-tint p-2.5 sm:p-3"
			ref={grid}
		>
			<legend className="sr-only">
				Mines board, {MINES_SIDE} by {MINES_SIDE} tiles
			</legend>
			{TILES.map((tile) => (
				<MineTile
					canOpen={playable && pending === null && faceOf(tile, tiles) === null}
					inTabOrder={tile === cursor}
					key={tile}
					onFocus={() => setCursor(tile)}
					onKeyDown={(event) => move(event, tile)}
					onOpen={() => {
						// The sound of the answer needs a press to start from.
						sounds.prepare();
						onPick(tile);
					}}
					tile={tile}
					tiles={tiles}
					waits={tile === pending}
				/>
			))}
		</fieldset>
	);
}

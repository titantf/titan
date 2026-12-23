"use client";

import { plainText } from "@hype/contracts/colour-codes";
import { cn } from "@hype/ui/lib/utils";
import {
	type CSSProperties,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";

import { ItemImg, itemFrame } from "@/components/items/item-image";
import { prefersReducedMotion } from "@/lib/a11y";
import { qualityColor } from "@/lib/items";
import { playSfx } from "@/lib/sfx";

import {
	buildStrip,
	jitterOf,
	landingOffset,
	REEL_DURATION_MS,
	REEL_EASING,
	REEL_GAP,
	REEL_LAND_INDEX,
	REEL_TILE,
	type ReelItem,
	tickTimes,
} from "./reel-model";

type Phase = "ready" | "rolling" | "landed";

/**
 * The rolling reel of a chest opening: item tiles race past and slow down
 * until the won item stops under the marker. The result is already decided
 * and in the inventory when this plays; `fillers` are other things the chest
 * could have given. With reduced motion, with `skip`, or without fillers the
 * won item is simply shown. It ticks as items pass the marker (silent for a
 * player who turned the site's sounds off).
 */
export function ChestReel<T extends ReelItem>({
	fillers,
	won,
	seed,
	skip = false,
	onLanded,
	className,
}: {
	fillers: T[];
	won: T;
	/** Stable per opening (the new inventory id): fixes where the reel stops. */
	seed: string;
	skip?: boolean;
	onLanded: () => void;
	className?: string;
}) {
	const viewport = useRef<HTMLDivElement>(null);
	const landed = useRef<boolean>(false);
	const ticks = useRef<number[]>([]);
	const [phase, setPhase] = useState<Phase>("ready");
	const [offset, setOffset] = useState(0);
	const [tile, setTile] = useState<number>(REEL_TILE.lg);
	const strip = useMemo(() => buildStrip(fillers, won), [fillers, won]);
	const still = strip.length === 1;

	const finish = () => {
		if (landed.current) {
			return;
		}
		landed.current = true;
		setPhase("landed");
		onLanded();
	};
	const finishRef = useRef(finish);
	finishRef.current = finish;

	// Measure, then start the roll on the next frame so the browser has a
	// starting position to animate from.
	useEffect(() => {
		const node = viewport.current;
		if (!node || still) {
			finishRef.current();
			return;
		}
		const width = node.clientWidth;
		const size = width < 480 ? REEL_TILE.sm : REEL_TILE.lg;
		setTile(size);
		const slide = landingOffset({
			gap: REEL_GAP,
			jitter: jitterOf(seed),
			landIndex: REEL_LAND_INDEX,
			tile: size,
			viewport: width,
		});
		setOffset(slide);
		ticks.current = tickTimes({
			gap: REEL_GAP,
			offset: slide,
			tile: size,
			viewport: width,
		});
		if (prefersReducedMotion()) {
			finishRef.current();
			return;
		}
		const frame = requestAnimationFrame(() => setPhase("rolling"));
		// The transition end event can be lost (a hidden tab): never hang.
		const guard = setTimeout(() => finishRef.current(), REEL_DURATION_MS + 600);
		return () => {
			cancelAnimationFrame(frame);
			clearTimeout(guard);
		};
	}, [seed, still]);

	// The ticks of the roll; a skip or closing the window stops them.
	useEffect(() => {
		if (phase !== "rolling") {
			return;
		}
		const timers = ticks.current.map((at) =>
			setTimeout(() => playSfx("tick", { volume: 0.6 }), at)
		);
		return () => {
			for (const timer of timers) {
				clearTimeout(timer);
			}
		};
	}, [phase]);

	useEffect(() => {
		if (skip) {
			finishRef.current();
		}
	}, [skip]);

	if (still) {
		return (
			<div className={cn("flex justify-center py-2", className)}>
				<span
					className="item-frame flex size-28 items-center justify-center p-2"
					{...itemFrame(won.quality)}
				>
					<ItemImg
						alt={plainText(won.name)}
						image={won.image}
						preview={false}
						size={112}
					/>
				</span>
			</div>
		);
	}

	const stopped = phase === "landed";
	return (
		<div
			aria-hidden="true"
			className={cn(
				"relative overflow-hidden rounded-xl bg-tint py-3 [mask-image:linear-gradient(90deg,transparent,black_12%,black_88%,transparent)]",
				className
			)}
			ref={viewport}
		>
			<div
				className="flex w-max will-change-transform"
				onTransitionEnd={(event) => {
					if (event.propertyName === "transform") {
						finish();
					}
				}}
				style={{
					gap: REEL_GAP,
					transform:
						phase === "ready"
							? "translate3d(0,0,0)"
							: `translate3d(${-offset}px,0,0)`,
					transition:
						phase === "rolling"
							? `transform ${REEL_DURATION_MS}ms ${REEL_EASING}`
							: "none",
				}}
			>
				{strip.map((entry, index) => (
					<span
						className={cn(
							"item-frame flex shrink-0 items-center justify-center p-2 transition-[opacity,scale] duration-300",
							stopped && !entry.won && "opacity-35",
							stopped && entry.won && "scale-110"
						)}
						key={entry.key}
						{...itemFrame(entry.item.quality)}
						style={
							{
								...itemFrame(entry.item.quality).style,
								height: tile,
								width: tile,
							} as CSSProperties
						}
					>
						<ItemImg
							alt=""
							image={entry.item.image}
							// The first tiles are on screen at once: load them eagerly.
							priority={index < 8 || entry.won}
							size={tile}
						/>
					</span>
				))}
			</div>
			{/* The marker: a bar through the middle with a notch above and below. */}
			<span
				className="pointer-events-none absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 rounded-full bg-foreground"
				style={
					stopped ? { backgroundColor: qualityColor(won.quality) } : undefined
				}
			/>
			<span className="pointer-events-none absolute top-0 left-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rotate-45 rounded-[2px] bg-foreground" />
			<span className="pointer-events-none absolute bottom-0 left-1/2 size-3 -translate-x-1/2 translate-y-1/2 rotate-45 rounded-[2px] bg-foreground" />
		</div>
	);
}

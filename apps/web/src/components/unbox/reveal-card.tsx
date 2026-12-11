"use client";

import { plainText } from "@hype/contracts/colour-codes";
import type { CSSProperties } from "react";
import { useEffect, useRef, useState } from "react";
import { ColouredText } from "@/components/name-tags/coloured-text";

import { TitanMark } from "@/components/site/logo";
import { qualityColor } from "@/lib/items";
import { playSfx, rarityTier, revealSfxFor } from "@/lib/sfx";

import type { UnboxItem } from "./types";

/*
 * Flip sounds are shared by every card on the page: a ripple of many cards
 * would otherwise play dozens of chimes at once. A flip that lands right on
 * the heels of another one is a light tick instead (a ratchet for a ripple),
 * and a skip can hush the lot for a moment.
 */
let lastFlipSoundAt = Number.NEGATIVE_INFINITY;
let lastTickAt = Number.NEGATIVE_INFINITY;
let hushUntil = 0;

/** Silence card flip sounds for `ms` (e.g. a Skip flips everything at once). */
export function hushRevealSounds(ms: number) {
	hushUntil = performance.now() + ms;
}

function playFlipSound(quality: string) {
	const now = performance.now();
	if (now < hushUntil) {
		return;
	}
	const tier = rarityTier(quality);
	if (now - lastFlipSoundAt < (tier === 0 ? 160 : 70)) {
		lastFlipSoundAt = now;
		if (now - lastTickAt >= 45) {
			lastTickAt = now;
			playSfx("tick", { pitch: 1 + tier * 0.15, volume: 0.55 });
		}
		return;
	}
	lastFlipSoundAt = now;
	playSfx(revealSfxFor(quality));
}

/**
 * A face-down card that turns over to show an item. The back is the Titan
 * mark on dark card stock; the face is lit in the item's rarity colour, and
 * Sacred and up wear the drifting 2026 foil around the edge. It plays its
 * reveal sound when it turns (not when it mounts already turned). Styles:
 * `.unbox-card` in unbox.css; reduced motion / Quiet cross-fade instead.
 */
export function RevealCard({
	item,
	flipped,
	onFlip,
	delayMs = 0,
	size = "md",
}: {
	item: UnboxItem;
	flipped: boolean;
	onFlip?: () => void;
	delayMs?: number;
	size?: "md" | "lg";
}) {
	const tier = rarityTier(item.quality);
	// Mounted already turned: no flip, no pop, no sound.
	const [still] = useState(flipped);
	const wasFlipped = useRef(flipped);
	const focusFace = useRef<boolean>(false);
	const faceRef = useRef<HTMLElement>(null);

	useEffect(() => {
		if (!flipped || wasFlipped.current) {
			wasFlipped.current = flipped;
			return;
		}
		wasFlipped.current = true;
		// Whoever turned it from the keyboard keeps their place: on the face.
		if (focusFace.current) {
			focusFace.current = false;
			faceRef.current?.focus({ preventScroll: true });
		}
		const timer = window.setTimeout(() => playFlipSound(item.quality), delayMs);
		return () => window.clearTimeout(timer);
	}, [flipped, delayMs, item.quality]);

	const label = `${item.quality} ${plainText(item.name)}${item.label ? `, ${item.label}` : ""}`;
	const faceBody = (
		<>
			<span className="unbox-card-art">{item.image}</span>
			<span className="unbox-card-name">
				<ColouredText text={item.name} />
			</span>
			<span className="unbox-card-quality">{item.quality}</span>
			{item.badge ? (
				<span className="unbox-card-badge">{item.badge}</span>
			) : null}
		</>
	);

	return (
		<div
			className="unbox-card"
			data-flipped={flipped ? "" : undefined}
			data-size={size}
			data-still={still ? "" : undefined}
			data-tier={tier}
			style={
				{
					"--delay": `${Math.max(0, Math.round(delayMs))}ms`,
					"--rar": qualityColor(item.quality),
				} as CSSProperties
			}
		>
			<div className="unbox-card-inner">
				{onFlip && !flipped ? (
					<button
						aria-label="Face-down card. Turn it over"
						className="unbox-card-back"
						onClick={() => {
							focusFace.current = true;
							onFlip();
						}}
						type="button"
					>
						<CardBack />
					</button>
				) : (
					<span aria-hidden="true" className="unbox-card-back" inert={flipped}>
						<CardBack />
					</span>
				)}
				{item.onClick ? (
					<button
						aria-hidden={flipped ? undefined : true}
						aria-label={label}
						className="unbox-card-face unbox-card-face-button"
						inert={!flipped}
						onClick={item.onClick}
						ref={(el) => {
							faceRef.current = el;
						}}
						type="button"
					>
						{faceBody}
					</button>
				) : (
					<span
						aria-hidden={flipped ? undefined : true}
						aria-label={label}
						className="unbox-card-face"
						inert={!flipped}
						ref={(el) => {
							faceRef.current = el;
						}}
						role="img"
						tabIndex={-1}
					>
						{faceBody}
					</span>
				)}
			</div>
		</div>
	);
}

function CardBack() {
	return (
		<span aria-hidden="true" className="unbox-card-back-art">
			<TitanMark className="unbox-card-mark h-[42%] w-auto" small />
		</span>
	);
}

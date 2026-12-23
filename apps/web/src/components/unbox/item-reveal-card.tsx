"use client";

import { plainText } from "@hype/contracts/colour-codes";
import { itemLevelLabel } from "@hype/contracts/item-schema";
import { itemTypeName } from "@hype/contracts/item-type-names";
import {
	type UnusualEffectView,
	unusualLine,
} from "@hype/contracts/unusual-effects";
import { type CSSProperties, type ReactNode, useEffect, useState } from "react";

import { ItemImg } from "@/components/items/item-image";
import { itemKindLabel } from "@/components/items/item-type-info";
import { ColouredText } from "@/components/name-tags/coloured-text";
import { TitanMark } from "@/components/site/logo";
import { normalizeQuality, qualityColor } from "@/lib/items";
import { playSfx, rarityTier, revealSfxFor } from "@/lib/sfx";

/** One item as the reveal shows it: what was bought or pulled. */
export interface RevealItem {
	/** Item function, so a text item draws its own text. */
	function?: string | null;
	image: string | null | undefined;
	/** The level this copy rolled (null or left out: no level). */
	level?: number | null;
	/** The definition's range, for the roll before the level lands. */
	levelRange?: { max: number; min: number } | null;
	name: string;
	quality: string | null | undefined;
	type?: string | null;
	/** The effect of an Unusual title (#1449). */
	unusual?: UnusualEffectView | null;
}

/** When the card has turned face up (bcr-turn: 640ms delay + most of 1s). */
export const ITEM_TURNED_MS = 1100;

/** The level starts rolling as the face comes round, and slows to a stop. */
const ROLL_FROM_MS = 820;
const ROLL_STEPS = [45, 45, 50, 55, 60, 70, 80, 95, 115, 140, 170];

/** The Quiet look or reduced motion: fade in, no turn and no roll. */
export function wantsCalmMotion(): boolean {
	if (typeof window === "undefined") {
		return true;
	}
	return (
		"quiet" in document.documentElement.dataset ||
		window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true
	);
}

/** "Rolled level 42 of 1 to 100." when the item rolls a level, else "". */
export function rolledLine(
	level: number | null | undefined,
	range: { max: number; min: number } | null | undefined
): string {
	if (typeof level !== "number" || level < 1 || !range) {
		return "";
	}
	return range.max > range.min
		? `Rolled level ${level} of ${range.min} to ${range.max}.`
		: "";
}

function randomIn(min: number, max: number, not: number): number {
	const value = min + Math.floor(Math.random() * (max - min + 1));
	if (value !== not) {
		return value;
	}
	return value === max ? min : value + 1;
}

/** The tick under each rolled level: higher and louder on the one that lands. */
function tickSound(
	i: number,
	final: boolean
): { pitch: number; volume: number } {
	if (final) {
		return { pitch: 1.25, volume: 0.45 };
	}
	return { pitch: 0.9 + i * 0.03, volume: 0.25 };
}

/**
 * The level on the card: with a range to roll through, random levels tick
 * past, slowing down, and the copy's own level lands last. Otherwise the
 * level as it is, landed from the start.
 */
function useRolledLevel(
	level: number | null,
	min: number,
	max: number,
	rolls: boolean,
	sound: boolean
): { landed: boolean; shown: number | null } {
	const [shown, setShown] = useState<number | null>(() =>
		rolls && level !== null ? randomIn(min, max, level) : level
	);
	const [landed, setLanded] = useState(!rolls);

	useEffect(() => {
		if (!rolls || level === null) {
			return;
		}
		const timers: number[] = [];
		let at = ROLL_FROM_MS;
		let last = -1;
		for (const [i, step] of ROLL_STEPS.entries()) {
			at += step;
			const final = i === ROLL_STEPS.length - 1;
			const tick = tickSound(i, final);
			timers.push(
				window.setTimeout(() => {
					last = final ? level : randomIn(min, max, last);
					setShown(last);
					setLanded(final);
					if (sound) {
						playSfx("tick", tick);
					}
				}, at)
			);
		}
		return () => {
			for (const timer of timers) {
				window.clearTimeout(timer);
			}
		};
	}, [level, max, min, rolls, sound]);

	return { landed, shown };
}

/**
 * The card a bought or unboxed item is revealed on (#852): it rises face
 * down with the Titan mark on its back, turns over to the item on ink lit in
 * its rarity colour, and the level rolls through the item's range before
 * landing on the copy's own. The rarity is the band at its foot; Sacred and
 * up wear the drifting 2026 foil. `calm` (Quiet look, reduced motion) fades
 * the face in with the level already there. Styles: unbox-reveal.css.
 */
export function ItemRevealCard({
	item,
	calm: calmProp,
	sound = true,
	size = "lg",
}: {
	item: RevealItem;
	calm?: boolean;
	/** Play the reveal sound as it turns and the level's ticks. */
	sound?: boolean;
	size?: "lg" | "md";
}) {
	const [ownCalm] = useState(wantsCalmMotion);
	const calm = calmProp ?? ownCalm;
	const level =
		typeof item.level === "number" && item.level > 0 ? item.level : null;
	const range = item.levelRange;
	const rolls =
		!calm &&
		level !== null &&
		!!range &&
		range.max > range.min &&
		level >= range.min &&
		level <= range.max;
	const { landed, shown } = useRolledLevel(
		level,
		range?.min ?? 0,
		range?.max ?? 0,
		rolls,
		sound
	);
	const quality = normalizeQuality(item.quality) ?? item.quality ?? "";
	const tier = rarityTier(item.quality);

	useEffect(() => {
		if (!sound) {
			return;
		}
		const timer = window.setTimeout(
			() => playSfx(revealSfxFor(item.quality)),
			calm ? 0 : ITEM_TURNED_MS - 300
		);
		return () => window.clearTimeout(timer);
	}, [calm, item.quality, sound]);

	const typeName = item.type ? itemTypeName(item.type) : "";
	let kind: ReactNode = null;
	if (level !== null) {
		kind = (
			<>
				<span aria-hidden>
					Level{" "}
					<span className="ir-level" data-landed={landed ? "" : undefined}>
						{shown}
					</span>
					{typeName ? ` ${typeName}` : ""}
				</span>
				<span className="sr-only">{itemLevelLabel(level, typeName)}</span>
			</>
		);
	} else if (item.type) {
		kind = itemKindLabel({ levelRange: range, type: item.type });
	}

	return (
		<div
			className="ir-card"
			data-calm={calm ? "" : undefined}
			data-size={size}
			data-tier={tier}
			style={{ "--rar": qualityColor(item.quality) } as CSSProperties}
		>
			<div className="ir-flip">
				<div aria-hidden className="ir-side ir-back">
					<TitanMark className="ir-mark" small />
				</div>
				<div className="ir-side ir-face">
					<div className="ir-art">
						<ItemImg
							alt={plainText(item.name)}
							className="size-full object-contain"
							effect={
								item.type ? { fn: item.function, type: item.type } : undefined
							}
							image={item.image}
							preview={false}
							priority
							quality={item.quality}
							size={size === "lg" ? 256 : 192}
						/>
					</div>
					<p className="ir-name">
						<ColouredText text={item.name} />
					</p>
					{kind ? <p className="ir-kind">{kind}</p> : null}
					{item.unusual ? (
						<p className="ir-kind">{unusualLine(item.unusual)}</p>
					) : null}
					{quality ? <p className="ir-band">{quality}</p> : null}
				</div>
			</div>
		</div>
	);
}

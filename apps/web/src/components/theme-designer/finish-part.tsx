"use client";

import type { ThemeLook } from "@hype/contracts/theme-look";
import {
	cleanFinish,
	DRAWN_DEPTH,
	THEME_FINISH_LIMITS,
	type ThemeFinish,
	type ThemePattern,
} from "@hype/contracts/theme-scenery";
import { THEME_PATTERNS } from "@hype/contracts/theme-scenes";

import { PatternSheet } from "@/components/flair/made-scene";

import { ColorRow } from "./color-row";
import { PickTile } from "./pick-tile";
import { SliderRow } from "./slider-row";

const FRESH_PATTERN: Omit<ThemePattern, "id"> = {
	amount: 20,
	color: "#ffffff",
	size: 100,
};
const FRESH_TINT = 30;
/** A tile is small, so its pattern is too. */
const TILE_SIZE = 50;

/** The pattern over the scene, with its color, strength and size. */
function Pattern({
	onPattern,
	pattern,
}: {
	onPattern: (pattern: ThemePattern | undefined) => void;
	pattern: ThemePattern | undefined;
}) {
	return (
		<section className="space-y-3">
			<h2 className="font-medium text-sm">Pattern</h2>
			<div className="grid grid-cols-4 gap-2">
				<PickTile
					label="None"
					onPick={() => onPattern(undefined)}
					selected={!pattern}
				>
					{null}
				</PickTile>
				{THEME_PATTERNS.map(({ id, name }) => (
					<PickTile
						key={id}
						label={name}
						onPick={() => onPattern({ ...FRESH_PATTERN, ...pattern, id })}
						selected={pattern?.id === id}
					>
						<PatternSheet
							amount={70}
							color="var(--foreground)"
							id={id}
							size={TILE_SIZE}
						/>
					</PickTile>
				))}
			</div>
			{pattern ? (
				<div className="space-y-1">
					<ColorRow
						id="theme-pattern-color"
						label="Colour of the pattern"
						onColor={(color) => onPattern({ ...pattern, color })}
						value={pattern.color}
					/>
					<SliderRow
						label="Strength"
						max={THEME_FINISH_LIMITS.pattern[1]}
						min={THEME_FINISH_LIMITS.pattern[0]}
						onValue={(amount) => onPattern({ ...pattern, amount })}
						shown={`${pattern.amount}%`}
						step={5}
						value={pattern.amount}
					/>
					<SliderRow
						label="Size"
						max={THEME_FINISH_LIMITS.patternSize[1]}
						min={THEME_FINISH_LIMITS.patternSize[0]}
						onValue={(size) => onPattern({ ...pattern, size })}
						shown={`${pattern.size}%`}
						step={10}
						value={pattern.size}
					/>
				</div>
			) : null}
		</section>
	);
}

/** Blur, darkness, depth, a tint and a pattern over any scene (#1835). */
export function FinishPart({
	look,
	onFinish,
}: {
	look: ThemeLook;
	onFinish: (finish: ThemeFinish | undefined) => void;
}) {
	const { finish = {}, scene } = look;
	const { blur = 0, dark = 0, pattern, tint } = finish;
	const usual = scene.kind === "drawn" ? DRAWN_DEPTH : 0;
	const depth = finish.depth ?? usual;
	// Cleaned, so a slider back at its start leaves nothing behind.
	const put = (part: ThemeFinish) =>
		onFinish(cleanFinish({ ...finish, ...part }));
	return (
		<>
			<section className="space-y-1">
				<h2 className="font-medium text-sm">Finish</h2>
				<SliderRow
					label="Depth"
					max={THEME_FINISH_LIMITS.depth[1]}
					min={THEME_FINISH_LIMITS.depth[0]}
					onValue={(next) => put({ depth: next === usual ? undefined : next })}
					shown={depth === 0 ? "Off" : `${depth}%`}
					step={5}
					value={depth}
				/>
				<SliderRow
					label="Blur"
					max={THEME_FINISH_LIMITS.blur[1]}
					min={THEME_FINISH_LIMITS.blur[0]}
					onValue={(next) => put({ blur: next })}
					shown={blur === 0 ? "Off" : String(blur)}
					value={blur}
				/>
				<SliderRow
					label="Darker"
					max={THEME_FINISH_LIMITS.dark[1]}
					min={THEME_FINISH_LIMITS.dark[0]}
					onValue={(next) => put({ dark: next })}
					shown={dark === 0 ? "Off" : `${dark}%`}
					step={5}
					value={dark}
				/>
				<ColorRow
					id="theme-tint"
					label="Tint"
					onClear={tint ? () => put({ tint: undefined }) : undefined}
					onColor={(color) =>
						put({ tint: { amount: tint?.amount ?? FRESH_TINT, color } })
					}
					value={tint?.color ?? look.day.button}
				/>
				{tint ? (
					<SliderRow
						label="Strength of the tint"
						max={THEME_FINISH_LIMITS.tint[1]}
						min={THEME_FINISH_LIMITS.tint[0]}
						onValue={(amount) => put({ tint: { ...tint, amount } })}
						shown={`${tint.amount}%`}
						step={5}
						value={tint.amount}
					/>
				) : null}
				<p className="text-muted-foreground text-xs">
					Depth lets the scene follow the pointer, and the scroll on a phone.
				</p>
			</section>
			<Pattern onPattern={(next) => put({ pattern: next })} pattern={pattern} />
		</>
	);
}

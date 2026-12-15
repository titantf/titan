"use client";

import { Slider as SliderPrimitive } from "@base-ui/react/slider";
import { cn } from "cn";
import { PipetteIcon } from "lucide-react";
import { type CSSProperties, useEffect, useId, useState } from "react";

import {
	type Hsva,
	hsvToRgb,
	parseColor,
	parseHex,
	type Rgba,
	rgbToHsv,
	sameColor,
	toHexString,
} from "../lib/color";
import { Button } from "./button";
import { ColorPickerArea } from "./color-picker-area";
import { Input } from "./input";
import { Popover, PopoverContent, PopoverTrigger } from "./popover";

// The colour picker our other apps share (Dice UI's: a square, hue and
// alpha sliders, a hex box and the eye dropper), rebuilt on Base UI so it
// matches the rest of Titan's controls.

const WHITE: Rgba = { a: 1, b: 255, g: 255, r: 255 };

const CHECKERBOARD =
	"repeating-conic-gradient(#ccc 0% 25%, #fff 0% 50%) 0 0 / 8px 8px";

const HUE_TRACK =
	"linear-gradient(to right, #f00 0%, #ff0 16.66%, #0f0 33.33%, #0ff 50%, #00f 66.66%, #f0f 83.33%, #f00 100%)";

/** A colour as a swatch: see-through colours sit on a checkerboard. */
function swatchStyle(color: Rgba | null): CSSProperties {
	if (!color) {
		return { background: CHECKERBOARD };
	}
	const css = `rgb(${color.r} ${color.g} ${color.b} / ${color.a})`;
	return color.a < 1
		? { background: `linear-gradient(${css}, ${css}), ${CHECKERBOARD}` }
		: { backgroundColor: css };
}

interface EyeDropperApi {
	open: () => Promise<{ sRGBHex: string }>;
}

declare global {
	interface Window {
		EyeDropper?: new () => EyeDropperApi;
	}
}

function ChannelSlider({
	label,
	max,
	onChange,
	trackStyle,
	value,
}: {
	label: string;
	max: number;
	onChange: (value: number) => void;
	trackStyle: CSSProperties;
	value: number;
}) {
	return (
		<SliderPrimitive.Root
			className="w-full"
			max={max}
			min={0}
			onValueChange={(next) =>
				onChange(Array.isArray(next) ? (next[0] ?? 0) : (next as number))
			}
			step={1}
			thumbAlignment="edge"
			value={Math.round(value)}
		>
			<SliderPrimitive.Control className="relative flex h-5 w-full touch-none select-none items-center">
				<SliderPrimitive.Track
					className="relative h-3 w-full grow rounded-full ring-1 ring-border"
					style={{ ...trackStyle, forcedColorAdjust: "none" }}
				>
					<SliderPrimitive.Thumb
						aria-label={label}
						className="block size-4 rounded-full border-2 border-white bg-transparent shadow-[0_0_0_1px_rgb(0_0_0/0.4)] outline-none focus-visible:ring-3 focus-visible:ring-ring"
					/>
				</SliderPrimitive.Track>
			</SliderPrimitive.Control>
		</SliderPrimitive.Root>
	);
}

export interface ColorPickerProps {
	/** Show an alpha slider and write `#rrggbbaa` for see-through colours. */
	alpha?: boolean;
	className?: string;
	/** Id of text that explains the colour, such as a contrast warning. */
	describedBy?: string;
	disabled?: boolean;
	/** Shown when `value` is empty or not a colour, e.g. the game default
	 * (a hex or CSS `rgb()`). */
	fallback?: string;
	id?: string;
	/** What the colour is for: names the button and the picker's parts. */
	label: string;
	/** Called with lowercase `#rrggbb` (or `#rrggbbaa` with `alpha`). */
	onValueChange: (hex: string) => void;
	/** Quick picks shown under the hex box. */
	swatches?: readonly { hex: string; name: string }[];
	/** Any hex: `#rgb`, `#rrggbb` or `#rrggbbaa`, the `#` optional. */
	value: string | null | undefined;
}

/**
 * A swatch button that opens the colour picker: a saturation and brightness
 * square, a hue slider, an optional alpha slider, a hex box, the eye dropper
 * where the browser has one, and optional quick picks.
 */
export function ColorPicker({
	alpha = false,
	className,
	describedBy,
	disabled,
	fallback,
	id,
	label,
	onValueChange,
	swatches,
	value,
}: ColorPickerProps) {
	const hexId = useId();
	const current = parseHex(value);
	const [hsv, setHsv] = useState<Hsva>(() =>
		rgbToHsv(current ?? parseColor(fallback) ?? WHITE)
	);
	const [text, setText] = useState("");
	const [dropper, setDropper] = useState(false);

	// A new value from outside moves the picker; our own echo does not, so a
	// grey keeps the hue it was picked on.
	useEffect(() => {
		const next = parseHex(value);
		if (next) {
			setHsv((prev) =>
				sameColor(hsvToRgb(prev), next, alpha) ? prev : rgbToHsv(next)
			);
		}
	}, [value, alpha]);

	useEffect(() => {
		setDropper(typeof window.EyeDropper === "function");
	}, []);

	const rgb = hsvToRgb(hsv);
	const hex = toHexString(rgb, alpha);

	const commit = (next: Hsva) => {
		setHsv(next);
		onValueChange(toHexString(hsvToRgb(next), alpha));
	};
	const commitRgb = (next: Rgba) => commit(rgbToHsv(next));

	const commitText = () => {
		const typed = parseHex(text);
		if (typed) {
			commitRgb(alpha ? typed : { ...typed, a: 1 });
		}
		setText(hex);
	};

	const pickFromScreen = async () => {
		if (!window.EyeDropper) {
			return;
		}
		try {
			const picked = parseHex((await new window.EyeDropper().open()).sRGBHex);
			if (picked) {
				commitRgb({ ...picked, a: hsv.a });
			}
		} catch {
			// Closed with Escape: nothing picked.
		}
	};

	return (
		<Popover
			onOpenChange={(open) => {
				if (open) {
					setText(hex);
				}
			}}
		>
			<PopoverTrigger
				aria-describedby={describedBy}
				aria-label={`${label}: pick a colour`}
				className={cn(
					"size-8 shrink-0 cursor-pointer rounded-lg outline-none ring-1 ring-border ring-inset focus-visible:ring-3 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50",
					className
				)}
				data-slot="color-picker-trigger"
				disabled={disabled}
				id={id}
				style={{
					...swatchStyle(current ?? parseColor(fallback)),
					forcedColorAdjust: "none",
				}}
				type="button"
			/>
			<PopoverContent
				align="start"
				aria-label={label}
				className="w-64 gap-3 p-3"
				collisionPadding={8}
			>
				<ColorPickerArea
					label={`${label}: saturation and brightness`}
					onChange={commit}
					value={hsv}
				/>
				<ChannelSlider
					label={`${label}: hue`}
					max={360}
					onChange={(h) => commit({ ...hsv, h })}
					trackStyle={{ background: HUE_TRACK }}
					value={hsv.h}
				/>
				{alpha ? (
					<ChannelSlider
						label={`${label}: opacity`}
						max={100}
						onChange={(a) => commit({ ...hsv, a: a / 100 })}
						trackStyle={{
							background: `linear-gradient(to right, transparent, rgb(${rgb.r} ${rgb.g} ${rgb.b})), ${CHECKERBOARD}`,
						}}
						value={hsv.a * 100}
					/>
				) : null}
				<div className="flex items-center gap-2">
					<span
						aria-hidden
						className="size-8 shrink-0 rounded-lg ring-1 ring-border ring-inset"
						style={{ ...swatchStyle(rgb), forcedColorAdjust: "none" }}
					/>
					<label className="sr-only" htmlFor={hexId}>
						{`${label}: hex code`}
					</label>
					<Input
						aria-invalid={text !== "" && !parseHex(text) ? true : undefined}
						autoComplete="off"
						className="font-mono uppercase"
						id={hexId}
						maxLength={alpha ? 9 : 7}
						onBlur={commitText}
						onChange={(event) => setText(event.target.value)}
						onKeyDown={(event) => {
							if (event.key === "Enter") {
								event.preventDefault();
								commitText();
							}
						}}
						spellCheck={false}
						value={text}
					/>
					{dropper ? (
						<Button
							aria-label={`${label}: pick from the screen`}
							onClick={pickFromScreen}
							size="icon"
							type="button"
							variant="outline"
						>
							<PipetteIcon />
						</Button>
					) : null}
				</div>
				{swatches?.length ? (
					<div className="flex flex-wrap gap-1.5">
						{swatches.map((swatch) => {
							const color = parseHex(swatch.hex);
							const picked = color ? sameColor(color, rgb) : false;
							return (
								<button
									aria-label={swatch.name}
									aria-pressed={picked}
									className="size-6 rounded-full outline-none ring-1 ring-border ring-offset-2 ring-offset-popover focus-visible:ring-3 focus-visible:ring-ring aria-pressed:ring-2 aria-pressed:ring-foreground"
									key={swatch.hex}
									onClick={() => color && commitRgb({ ...color, a: hsv.a })}
									style={{ ...swatchStyle(color), forcedColorAdjust: "none" }}
									title={swatch.name}
									type="button"
								/>
							);
						})}
					</div>
				) : null}
			</PopoverContent>
		</Popover>
	);
}

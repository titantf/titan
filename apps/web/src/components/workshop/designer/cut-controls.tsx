"use client";

import type { DesignerKind } from "@hype/contracts/workshop-designer";
import { Button } from "@hype/ui/components/button";
import { Label } from "@hype/ui/components/label";
import { Slider } from "@hype/ui/components/slider";
import { Switch } from "@hype/ui/components/switch";
import { DownloadIcon } from "lucide-react";
import { useId } from "react";
import { Num } from "@/components/core/num";
import { formatNumber } from "@/lib/format";

/** A slider's value (Base UI hands back a number or a one-element array). */
export const one = (value: number | readonly number[]): number =>
	typeof value === "number" ? value : (value[0] ?? 0);

const NOT_FILE_SAFE = /[^a-z0-9]+/g;
const EDGE_DASHES = /^-+|-+$/g;

/** The downloaded file is named after the item. */
export const fileSlug = (name: string, fallback: string): string =>
	name
		.trim()
		.toLowerCase()
		.replace(NOT_FILE_SAFE, "-")
		.replace(EDGE_DASHES, "") || fallback;

/** Save the WAV from the browser's memory (nothing is uploaded). */
export function downloadWav(
	wav: Uint8Array<ArrayBuffer>,
	fileName: string
): void {
	const url = URL.createObjectURL(new Blob([wav], { type: "audio/wav" }));
	const link = document.createElement("a");
	link.href = url;
	link.download = fileName;
	document.body.append(link);
	link.click();
	link.remove();
	setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function SliderRow({
	label,
	max,
	min = 0,
	onChange,
	step,
	unit,
	value,
}: {
	label: string;
	max: number;
	min?: number;
	onChange: (value: number) => void;
	step: number;
	unit: "%" | "ms" | "s";
	value: number;
}) {
	return (
		<div className="grid gap-1.5">
			<div className="flex items-baseline justify-between gap-2 text-sm">
				<span className="font-medium">{label}</span>
				<span className="text-muted-foreground tabular-nums">
					{unit === "s" ? value.toFixed(2) : formatNumber(value)}
					{unit === "%" ? unit : ` ${unit}`}
				</span>
			</div>
			<Slider
				max={max}
				min={min}
				onValueChange={(next) => onChange(one(next))}
				step={step}
				thumbLabel={label}
				value={[value]}
			/>
		</div>
	);
}

/** How the cut starts and ends: fades, or the crossfade of a loop. */
export interface CutShape {
	crossfadeMs: number;
	fadeInMs: number;
	fadeOutMs: number;
}

/** Length of the cut and its fades (a loop gets a crossfade instead). */
export function ShapeSliders({
	kind,
	lengthSeconds,
	maxSeconds,
	minSeconds,
	onLength,
	onShape,
	shape,
}: {
	kind: DesignerKind;
	lengthSeconds: number;
	maxSeconds: number;
	minSeconds: number;
	onLength: (seconds: number) => void;
	onShape: (patch: Partial<CutShape>) => void;
	shape: CutShape;
}) {
	return (
		<div className="grid gap-4 sm:grid-cols-2">
			<SliderRow
				label="Length"
				max={maxSeconds}
				min={minSeconds}
				onChange={onLength}
				step={0.05}
				unit="s"
				value={lengthSeconds}
			/>
			{kind.loop ? (
				<SliderRow
					label="Crossfade at the loop point"
					max={500}
					onChange={(crossfadeMs) => onShape({ crossfadeMs })}
					step={10}
					unit="ms"
					value={shape.crossfadeMs}
				/>
			) : (
				<>
					<SliderRow
						label="Fade in"
						max={2000}
						onChange={(fadeInMs) => onShape({ fadeInMs })}
						step={10}
						unit="ms"
						value={shape.fadeInMs}
					/>
					<SliderRow
						label="Fade out"
						max={3000}
						onChange={(fadeOutMs) => onShape({ fadeOutMs })}
						step={10}
						unit="ms"
						value={shape.fadeOutMs}
					/>
				</>
			)}
		</div>
	);
}

/** "Even volume": on by default; says so when the source was already clipped. */
export function EvenVolume({
	checked,
	clipped,
	onChange,
}: {
	checked: boolean;
	clipped: boolean;
	onChange: (checked: boolean) => void;
}) {
	const id = useId();
	return (
		<div className="flex items-start gap-2">
			<Switch
				checked={checked}
				className="mt-0.5"
				id={id}
				onCheckedChange={onChange}
			/>
			<div className="space-y-0.5">
				<Label htmlFor={id}>Even volume</Label>
				<p className="text-muted-foreground text-xs">
					Brings the loudest moment to just under full volume, so your sound is
					as loud as everyone else's.
					{clipped
						? " This recording was already distorted where it is loudest. Even volume cannot repair that."
						: ""}
				</p>
			</div>
		</div>
	);
}

/** What the file will be, and the button that saves it. */
export function CutOutput({
	busy,
	facts,
	onDownload,
}: {
	busy: boolean;
	facts: { bytes: number; sampleRate: number; seconds: number };
	onDownload: () => void;
}) {
	return (
		<div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-tint px-3 py-2.5">
			<div className="space-y-0.5">
				<p className="font-medium text-sm tabular-nums">
					{facts.seconds.toFixed(2)} s, {facts.sampleRate / 1000} kHz, mono 16
					bit WAV, <Num value={Math.ceil(facts.bytes / 1024)} /> KB
				</p>
				<p className="text-muted-foreground text-xs">
					Once accepted, the site makes the MP3 for the game from it.
				</p>
			</div>
			<Button busy={busy} onClick={onDownload} type="button" variant="outline">
				<DownloadIcon />
				Download WAV
			</Button>
		</div>
	);
}

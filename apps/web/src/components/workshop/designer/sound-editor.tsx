"use client";

import type { DesignerKind } from "@hype/contracts/workshop-designer";
import { Button } from "@hype/ui/components/button";
import { Label } from "@hype/ui/components/label";
import { Slider } from "@hype/ui/components/slider";
import { Switch } from "@hype/ui/components/switch";
import {
	PlayIcon,
	ScissorsIcon,
	SquareIcon,
	ZoomInIcon,
	ZoomOutIcon,
} from "lucide-react";
import type { RefObject } from "react";
import { useCallback, useEffect, useId, useMemo, useState } from "react";

import { announce } from "@/lib/a11y";
import { pickWindow } from "@/lib/audio/energy";
import type { CutSettings } from "@/lib/audio/process";
import type { RenderedCut } from "@/lib/audio/render";
import { cutFacts, renderCut } from "@/lib/audio/render";
import type { Selection, SelectionLimits, View } from "@/lib/audio/selection";
import {
	clampSelection,
	formatClock,
	panView,
	revealSelection,
	setSelectionLength,
	zoomView,
} from "@/lib/audio/selection";
import type { CutShape } from "./cut-controls";
import {
	CutOutput,
	downloadWav,
	EvenVolume,
	fileSlug,
	one,
	ShapeSliders,
} from "./cut-controls";
import { SoundFilePicker } from "./sound-file";
import type { AudioSource } from "./use-audio";
import { useAudioSource, useClipPlayer } from "./use-audio";
import { Waveform } from "./waveform";

/** What the designer page asks of the sound editor. */
export interface SoundHandle {
	/** The cut as the WAV file, rendered now. */
	render: () => Promise<RenderedCut>;
}

/** Fades a cut starts with: 10 ms in, 150 ms out; a loop blends 80 ms. */
const DEFAULT_SHAPE: CutShape = {
	crossfadeMs: 80,
	fadeInMs: 10,
	fadeOutMs: 150,
};
/** The closest zoom: this many seconds across the waveform. */
const MIN_VIEW_SECONDS = 1;

function CutEditor({
	handle,
	itemName,
	kind,
	onReplace,
	source,
}: {
	handle: RefObject<SoundHandle | null>;
	itemName: string;
	kind: DesignerKind;
	onReplace: () => void;
	source: AudioSource;
}) {
	const loopId = useId();
	const { sampleRate, samples } = source;
	const total = samples.length;
	const limits = useMemo<SelectionLimits>(
		() => ({
			max: Math.round((kind.maxSeconds ?? 5) * sampleRate),
			min: Math.round((kind.minSeconds ?? 0.3) * sampleRate),
			total,
		}),
		[kind, sampleRate, total]
	);
	/** The loudest window of `length` samples (the kind's maximum at first). */
	const autoPick = useCallback(
		(length = limits.max): Selection => {
			const wanted = Math.min(length, limits.max, total);
			const pick = pickWindow(source.envelope, total, wanted);
			return clampSelection({ length: wanted, start: pick.start }, limits);
		},
		[limits, source.envelope, total]
	);

	const [selection, setSelection] = useState(() => autoPick());
	const [view, setView] = useState<View>({ from: 0, to: total });
	const [shape, setShape] = useState(DEFAULT_SHAPE);
	const [loopPlayback, setLoopPlayback] = useState(Boolean(kind.loop));
	const [evenVolume, setEvenVolume] = useState(true);
	const [busy, setBusy] = useState(false);
	const player = useClipPlayer();
	const { position, stop } = player;

	const seconds = (count: number) => count / sampleRate;
	const settings = useMemo<CutSettings>(
		() => ({
			...shape,
			length: selection.length,
			loop: Boolean(kind.loop),
			start: selection.start,
		}),
		[kind.loop, selection, shape]
	);
	const render = useCallback(
		() => renderCut(samples, sampleRate, settings, evenVolume),
		[evenVolume, sampleRate, samples, settings]
	);

	// The page downloads and submits through this handle.
	useEffect(() => {
		handle.current = { render };
		return () => {
			handle.current = null;
		};
	}, [handle, render]);

	// What is playing is no longer what is shown once the cut changes.
	// biome-ignore lint/correctness/useExhaustiveDependencies: stop when the cut's settings change
	useEffect(() => stop, [render, stop]);

	// biome-ignore lint/correctness/useExhaustiveDependencies: once per file and kind (the editor remounts for a new one)
	useEffect(() => {
		announce(
			`Picked the loudest ${(selection.length / sampleRate).toFixed(1)} seconds, starting at ${formatClock(selection.start / sampleRate)}.`
		);
	}, []);

	const change = (next: Selection) => {
		setSelection(next);
		setView((current) => revealSelection(current, next, total));
	};
	const getPlayhead = useCallback(() => {
		const at = position();
		return at === null ? null : selection.start + at * sampleRate;
	}, [position, sampleRate, selection.start]);

	const togglePlay = async () => {
		if (player.playing) {
			stop();
			return;
		}
		const cut = await render();
		await player.play(cut.samples, cut.sampleRate, loopPlayback);
	};
	const download = async () => {
		setBusy(true);
		try {
			const cut = await render();
			downloadWav(cut.wav, `${fileSlug(itemName, kind.id)}.wav`);
		} finally {
			setBusy(false);
		}
	};
	const zoom = (factor: number) =>
		setView((current) =>
			zoomView(
				current,
				factor,
				selection.start + selection.length / 2,
				total,
				MIN_VIEW_SECONDS * sampleRate
			)
		);

	const zoomed = view.to - view.from < total;
	const end = selection.start + selection.length;
	const fadeOutMs = kind.loop ? shape.crossfadeMs : shape.fadeOutMs;

	return (
		<div className="space-y-4">
			<div className="flex flex-wrap items-center justify-between gap-2">
				<p className="min-w-0 truncate text-sm">
					<span className="font-medium">{source.fileName}</span>{" "}
					<span className="text-muted-foreground tabular-nums">
						{formatClock(seconds(total))}
					</span>
				</p>
				<Button onClick={onReplace} size="sm" type="button" variant="ghost">
					Choose another file
				</Button>
			</div>

			<Waveform
				cut={{
					fadeIn: kind.loop ? 0 : (shape.fadeInMs / 1000) * sampleRate,
					fadeOut: (fadeOutMs / 1000) * sampleRate,
					limits,
					onChange: change,
					selection,
				}}
				getPlayhead={getPlayhead}
				label={`Cut window on ${source.fileName}`}
				onTogglePlay={togglePlay}
				peaks={source.peaks}
				playing={player.playing}
				sampleRate={sampleRate}
				view={view}
			/>

			<div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
				<p className="text-sm tabular-nums">
					<span className="font-medium">
						{formatClock(seconds(selection.start))} to{" "}
						{formatClock(seconds(end))}
					</span>{" "}
					<span className="text-muted-foreground">
						{seconds(selection.length).toFixed(2)} s of at most{" "}
						{kind.maxSeconds} s
					</span>
				</p>
				<div className="flex flex-wrap items-center gap-1">
					<Button
						aria-label="Zoom in"
						onClick={() => zoom(2)}
						size="icon-sm"
						type="button"
						variant="ghost"
					>
						<ZoomInIcon />
					</Button>
					<Button
						aria-label="Zoom out"
						disabled={!zoomed}
						onClick={() => zoom(0.5)}
						size="icon-sm"
						type="button"
						variant="ghost"
					>
						<ZoomOutIcon />
					</Button>
					<Button
						disabled={!zoomed}
						onClick={() => setView({ from: 0, to: total })}
						size="sm"
						type="button"
						variant="ghost"
					>
						Whole song
					</Button>
				</div>
			</div>
			{zoomed ? (
				<Slider
					max={Math.max(1, total - (view.to - view.from))}
					min={0}
					onValueChange={(next) =>
						setView((current) => panView(current, one(next), total))
					}
					step={Math.round(sampleRate / 10)}
					thumbLabel="Scroll the waveform"
					value={[view.from]}
				/>
			) : null}
			<p className="text-muted-foreground text-xs">
				Drag the window or its edges. With the waveform focused, the arrow keys
				move it 50 ms, with Shift 500 ms, and Space plays it.
			</p>

			<div className="flex flex-wrap items-center gap-x-4 gap-y-2">
				<Button onClick={togglePlay} type="button">
					{player.playing ? <SquareIcon /> : <PlayIcon />}
					{player.playing ? "Stop" : "Play the cut"}
				</Button>
				<Button
					onClick={() => change(autoPick(selection.length))}
					type="button"
					variant="outline"
				>
					<ScissorsIcon />
					Pick the loudest part
				</Button>
				<div className="flex items-center gap-2">
					<Switch
						checked={loopPlayback}
						id={loopId}
						onCheckedChange={setLoopPlayback}
					/>
					<Label htmlFor={loopId}>
						{kind.loop ? "Loop, as in the game" : "Loop while I listen"}
					</Label>
				</div>
			</div>

			<ShapeSliders
				kind={kind}
				lengthSeconds={Number(seconds(selection.length).toFixed(2))}
				maxSeconds={Number(seconds(Math.min(limits.max, total)).toFixed(2))}
				minSeconds={Number(seconds(Math.min(limits.min, total)).toFixed(2))}
				onLength={(value) =>
					change(setSelectionLength(selection, value * sampleRate, limits))
				}
				onShape={(patch) => setShape((current) => ({ ...current, ...patch }))}
				shape={shape}
			/>
			<EvenVolume
				checked={evenVolume}
				clipped={source.clipped}
				onChange={setEvenVolume}
			/>
			<CutOutput
				busy={busy}
				facts={cutFacts(selection.length, sampleRate)}
				onDownload={download}
			/>
		</div>
	);
}

/** Choose a song, get the best part cut out, adjust it, hear it, download it. */
export function SoundEditor({
	handle,
	itemName,
	kind,
	onReady,
}: {
	handle: RefObject<SoundHandle | null>;
	itemName: string;
	kind: DesignerKind;
	/** A file is loaded and a cut can be rendered (or not any more). */
	onReady: (ready: boolean) => void;
}) {
	const { clear, load, state } = useAudioSource();
	const ready = state.status === "ready";
	useEffect(() => onReady(ready), [onReady, ready]);
	if (state.status !== "ready") {
		return (
			<SoundFilePicker
				maxSeconds={kind.maxSeconds ?? 5}
				onFile={load}
				state={state}
			/>
		);
	}
	return (
		<CutEditor
			handle={handle}
			itemName={itemName}
			// A new kind has another maximum: start over from the auto pick.
			key={`${kind.id}:${state.source.fileName}:${state.source.samples.length}`}
			kind={kind}
			onReplace={clear}
			source={state.source}
		/>
	);
}

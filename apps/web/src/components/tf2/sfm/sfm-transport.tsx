"use client";

// Play, pause and a scrubber for the film on the stage. It keeps the clock's
// second itself, so the rest of the screen does not redraw on every frame.

import type { SfmStage } from "@hype/tf-stage";
import { Button } from "@hype/ui/components/button";
import { PauseIcon, PlayIcon } from "lucide-react";
import { type RefObject, useEffect, useState } from "react";

export type TimeListener = (seconds: number) => void;

export function SfmTransport({
	autoPlay,
	listener,
	seconds,
	stage,
}: {
	/** Whether the film starts by itself; read when this mounts. */
	autoPlay: boolean;
	/** Where the stage's clock is passed on from. */
	listener: RefObject<TimeListener | null>;
	/** How long the film runs. */
	seconds: number;
	stage: SfmStage | null;
}) {
	const [time, setTime] = useState(0);
	const [playing, setPlaying] = useState(autoPlay);

	useEffect(() => {
		listener.current = setTime;
		return () => {
			listener.current = null;
		};
	}, [listener]);

	function toggle() {
		if (!stage) {
			return;
		}
		if (playing) {
			stage.pause();
		} else {
			stage.play();
		}
		setPlaying(!playing);
	}

	return (
		<div className="flex items-center gap-3 rounded-xl bg-muted/50 p-1.5 pr-4">
			<Button
				aria-label={playing ? "Pause" : "Play"}
				disabled={!stage}
				onClick={toggle}
				size="icon"
				variant="secondary"
			>
				{playing ? <PauseIcon aria-hidden /> : <PlayIcon aria-hidden />}
			</Button>
			<input
				aria-label="Film position"
				className="h-1.5 min-w-0 flex-1 cursor-pointer accent-primary disabled:cursor-default"
				disabled={!stage}
				max={seconds}
				min={0}
				onChange={(event) => stage?.seek(Number(event.target.value))}
				step={0.01}
				type="range"
				value={Math.min(time, seconds)}
			/>
			<output className="shrink-0 text-muted-foreground text-sm tabular-nums">
				{time.toFixed(1)} of {seconds.toFixed(1)} s
			</output>
		</div>
	);
}

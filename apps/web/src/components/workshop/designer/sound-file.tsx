"use client";

import { Button } from "@hype/ui/components/button";
import { Spinner } from "@hype/ui/components/spinner";
import { cn } from "@hype/ui/lib/utils";
import { AudioLinesIcon, TriangleAlertIcon } from "lucide-react";
import { useId, useRef, useState } from "react";

import { useFileDrop } from "@/lib/use-file-drop";

import type { SourceState } from "./use-audio";

const ACCEPT = "audio/*,.mp3,.wav,.ogg,.m4a";

/**
 * Choose or drop the song to cut from. The file is read in the browser;
 * nothing is uploaded here.
 */
export function SoundFilePicker({
	maxSeconds,
	onFile,
	state,
}: {
	maxSeconds: number;
	onFile: (file: File) => void;
	state: Exclude<SourceState, { status: "ready" }>;
}) {
	const input = useRef<HTMLInputElement>(null);
	const hintId = useId();
	const [over, setOver] = useState(false);
	const reading = state.status === "reading";

	const dropTarget = useFileDrop<HTMLDivElement>((file) => {
		if (file && !reading) {
			onFile(file);
		}
	}, setOver);

	return (
		<div
			className={cn(
				"flex flex-col items-center gap-3 rounded-xl px-4 py-10 text-center transition-colors",
				over ? "bg-tint-strong" : "bg-tint"
			)}
			ref={dropTarget}
		>
			{reading ? (
				<>
					<Spinner className="size-6" />
					<p className="font-medium text-sm" role="status">
						Reading {state.fileName}
					</p>
					<p className="max-w-sm text-muted-foreground text-xs">
						Finding the loudest {maxSeconds} seconds. A long song takes a few
						seconds.
					</p>
				</>
			) : (
				<>
					<AudioLinesIcon aria-hidden className="size-8 text-brand-text" />
					<div className="space-y-1">
						<p className="font-display font-extrabold text-lg uppercase">
							Drop a song here
						</p>
						<p className="max-w-sm text-muted-foreground text-sm" id={hintId}>
							MP3, WAV, OGG or M4A, up to 30 MB. The best {maxSeconds} seconds
							are picked for you. Nothing is uploaded until you submit.
						</p>
					</div>
					<Button
						aria-describedby={hintId}
						onClick={() => input.current?.click()}
						type="button"
					>
						Choose a sound file
					</Button>
				</>
			)}
			{state.status === "error" ? (
				<p
					className="flex max-w-sm items-start gap-2 text-left text-destructive text-sm"
					role="alert"
				>
					<TriangleAlertIcon aria-hidden className="mt-0.5 size-4 shrink-0" />
					{state.message}
				</p>
			) : null}
			<input
				accept={ACCEPT}
				aria-label="Sound file"
				className="sr-only"
				disabled={reading}
				onChange={(event) => {
					const file = event.target.files?.[0];
					// The same file can be chosen again after an error.
					event.target.value = "";
					if (file) {
						onFile(file);
					}
				}}
				ref={input}
				tabIndex={-1}
				type="file"
			/>
		</div>
	);
}

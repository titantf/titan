"use client";

// The one big button of Easy SFM: writes the film on the stage out as a
// poster, a GIF or a video clip, in the browser, and hands it over as a
// download; or sets the frame as the player's page background. Nothing is
// uploaded.

import type { SfmStage } from "@hype/tf-stage";
import { Button } from "@hype/ui/components/button";
import { DownloadIcon } from "lucide-react";
import { useEffect, useState } from "react";

import { Choice } from "../choice";
import {
	BACKGROUND_SIZE,
	makeBackground,
	SfmBackgroundSet,
} from "./sfm-background";

const OUTPUTS = [
	{
		file: "png",
		height: 1080,
		id: "poster",
		name: "Poster",
		note: "PNG, 1920 by 1080",
		width: 1920,
	},
	{
		file: "gif",
		height: 270,
		id: "gif",
		name: "GIF loop",
		note: "GIF, 480 by 270",
		width: 480,
	},
	{
		file: "webm",
		height: 720,
		id: "clip",
		name: "Video clip",
		note: "WebM, 1280 by 720",
		width: 1280,
	},
	{
		file: "webp",
		...BACKGROUND_SIZE,
		id: "background",
		name: "Background",
		note: "Behind every page of the site",
	},
] as const;

type Output = (typeof OUTPUTS)[number];
export type OutputId = Output["id"];

interface Written {
	bytes: number;
	name: string;
	url: string;
}

const KB = 1024;

function write(
	stage: SfmStage,
	output: Output,
	onProgress: (done: number) => void
): Promise<Blob> {
	const { height, width } = output;
	if (output.id === "poster") {
		return stage.still(width, height);
	}
	if (output.id === "gif") {
		return stage.gif({ height, onProgress, width });
	}
	return stage.video({ height, onProgress, width });
}

export function SfmRender({
	name,
	onOutput,
	stage,
}: {
	/** The file's name, without its extension. */
	name: string;
	/** The output picked changed. */
	onOutput?: (id: OutputId) => void;
	stage: SfmStage | null;
}) {
	const [outputId, setOutputId] = useState<OutputId>(OUTPUTS[0].id);
	// A background just set: the picture it replaced, for the undo.
	const [setOver, setSetOver] = useState<{ before: Blob | null } | null>(null);
	const output = OUTPUTS.find((entry) => entry.id === outputId) ?? OUTPUTS[0];
	const [progress, setProgress] = useState<number | null>(null);
	const [written, setWritten] = useState<Written | null>(null);
	const [problem, setProblem] = useState("");

	// The file's blob URL is freed when a new file replaces it or the page goes.
	useEffect(
		() => () => {
			if (written) {
				URL.revokeObjectURL(written.url);
			}
		},
		[written]
	);

	async function render() {
		if (!stage || progress !== null) {
			return;
		}
		setProgress(0);
		setProblem("");
		const wasPlaying = stage.playing;
		stage.pause();
		try {
			if (output.id === "background") {
				setSetOver(await makeBackground(stage));
				return;
			}
			const blob = await write(stage, output, setProgress);
			setWritten({
				bytes: blob.size,
				name: `${name}.${output.file}`,
				url: URL.createObjectURL(blob),
			});
		} catch {
			setProblem(
				"The render didn't finish. Try again, or pick another output."
			);
		} finally {
			setProgress(null);
			if (wasPlaying) {
				stage.play();
			}
		}
	}

	const action = output.id === "background" ? "Set as background" : "Render";

	return (
		<div className="space-y-2">
			<fieldset
				aria-label="Output"
				className="grid grid-cols-2 gap-1.5 sm:grid-cols-4"
			>
				{OUTPUTS.map((entry) => (
					<Choice
						className="h-9 px-2 text-sm font-medium"
						disabled={progress !== null}
						key={entry.id}
						on={entry.id === output.id}
						onClick={() => {
							setOutputId(entry.id);
							onOutput?.(entry.id);
						}}
					>
						{entry.name}
					</Choice>
				))}
			</fieldset>
			<Button
				className="h-auto w-full flex-col gap-0 py-3"
				disabled={!stage || progress !== null}
				onClick={render}
				size="lg"
			>
				<span className="font-display text-xl leading-tight font-extrabold uppercase">
					{progress === null
						? action
						: `Rendering ${Math.round(progress * 100)}%`}
				</span>
				<span className="text-xs font-normal opacity-80">{output.note}</span>
			</Button>
			{output.id === "background" && setOver ? (
				<SfmBackgroundSet
					before={setOver.before}
					onUndone={() => setSetOver(null)}
				/>
			) : null}
			{written && output.id !== "background" ? (
				<Button
					className="w-full"
					nativeButton={false}
					render={<a download={written.name} href={written.url} />}
					variant="secondary"
				>
					<DownloadIcon aria-hidden />
					Save {written.name}, {Math.max(1, Math.round(written.bytes / KB))} KB
				</Button>
			) : null}
			{problem ? (
				<p className="text-destructive text-sm" role="alert">
					{problem}
				</p>
			) : null}
		</div>
	);
}

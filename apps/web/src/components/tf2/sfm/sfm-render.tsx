"use client";

// The one big button of Easy SFM: writes the film on the stage out as a
// poster, a GIF or a video clip, in the browser, and hands it over as a
// download; or sets the frame as the player's page background. Files are
// not uploaded: the last one is kept in this browser (render-store.ts) and
// offered again, and leaving the page during a render asks first.

import type { SfmStage } from "@hype/tf-stage";
import { Button } from "@hype/ui/components/button";
import { DownloadIcon, Trash2Icon } from "lucide-react";
import { useEffect, useState } from "react";

import { useUnsavedGuard } from "@/components/admin/items/use-unsaved-guard";
import { ConfirmDialog } from "@/components/core/confirm-button";
import { Choice } from "@/components/tf2/choice";
import { useMe } from "@/hooks/use-me";
import { saveBlob } from "@/lib/file-downloads";
import { type RenderedFile, renders } from "./render-store";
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

/** The finished file: save it, or take it off this browser. */
function FinishedFile({
	file,
	onRemove,
}: {
	file: RenderedFile;
	onRemove: () => void;
}) {
	return (
		<div className="flex gap-1.5">
			<Button
				className="min-w-0 flex-1"
				onClick={() => saveBlob(file.blob, file.name)}
				variant="secondary"
			>
				<DownloadIcon aria-hidden />
				<span className="truncate">
					Save {file.name}, {Math.max(1, Math.round(file.blob.size / KB))} KB
				</span>
			</Button>
			<Button
				aria-label={`Remove ${file.name}`}
				onClick={onRemove}
				size="icon"
				variant="ghost"
			>
				<Trash2Icon aria-hidden />
			</Button>
		</div>
	);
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
	const [written, setWritten] = useState<RenderedFile | null>(null);
	const [problem, setProblem] = useState("");
	const { data: me } = useMe();
	const userId = me?.user.id ?? null;
	const guard = useUnsavedGuard(progress !== null);

	// The player's last file of an earlier visit, unless a new one is here.
	useEffect(() => {
		let gone = false;
		renders.last(Date.now(), userId).then((kept) => {
			if (kept && !gone) {
				setWritten((now) => now ?? kept);
			}
		});
		return () => {
			gone = true;
		};
	}, [userId]);

	function remove() {
		setWritten(null);
		renders.forget();
	}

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
				setSetOver(await makeBackground(stage, userId));
				return;
			}
			const blob = await write(stage, output, setProgress);
			const file: RenderedFile = {
				account: userId ?? undefined,
				blob,
				made: Date.now(),
				name: `${name}.${output.file}`,
			};
			setWritten(file);
			await renders.keep(file);
		} catch {
			setProblem(
				"The render didn't finish. Try again, or pick another output."
			);
		} finally {
			setProgress(null);
			guard.stay();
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
						className="h-9 px-2 font-medium text-sm"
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
				<span className="font-display font-extrabold text-xl uppercase leading-tight">
					{progress === null
						? action
						: `Rendering ${Math.round(progress * 100)}%`}
				</span>
				<span className="font-normal text-xs opacity-80">{output.note}</span>
			</Button>
			{output.id === "background" && setOver ? (
				<SfmBackgroundSet
					before={setOver.before}
					onUndone={() => setSetOver(null)}
				/>
			) : null}
			{written && progress === null && output.id !== "background" ? (
				<FinishedFile file={written} onRemove={remove} />
			) : null}
			{problem ? (
				<p className="text-destructive text-sm" role="alert">
					{problem}
				</p>
			) : null}
			<ConfirmDialog
				confirmLabel="Leave"
				description="The render stops and its file is lost."
				destructive
				onConfirm={guard.leave}
				onOpenChange={(open) => (open ? undefined : guard.stay())}
				open={guard.pending !== null}
				title="Leave during the render?"
			/>
		</div>
	);
}

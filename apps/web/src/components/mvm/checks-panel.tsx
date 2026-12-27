"use client";

// The Mission Maker's side panel (#919): what each wave pays, the live
// checks, and the finished .pop file to download or copy.

import { Button } from "@hype/ui/components/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import { cn } from "@hype/ui/lib/utils";
import { CircleCheckIcon, DownloadIcon } from "lucide-react";
import { useMemo } from "react";

import {
	CopyCheckIcon,
	useCopied,
} from "@/components/core/micro/copy-check-icon";
import { type Mission, popFileName } from "@/lib/mvm/mission";
import { summarizeWave } from "@/lib/mvm/mission-checks";
import { exportPop } from "@/lib/mvm/pop-export";

import { CheckIcon, FixButton } from "./check-notes";
import { useMissionScene } from "./mission-scene";
import { useOpenSettings } from "./settings-dialog";
import { TOUCH_ROW } from "./touch";

const toNumber = (text: string) => {
	const value = Number(text);
	return Number.isFinite(value) ? value : 0;
};

function download(fileName: string, text: string) {
	const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
	const link = document.createElement("a");
	link.href = url;
	link.download = fileName;
	link.click();
	URL.revokeObjectURL(url);
}

function WaveTotals({ mission }: { mission: Mission }) {
	const summaries = mission.waves.map((wave) => ({
		id: wave.id,
		...summarizeWave(wave),
	}));
	const waveCredits = summaries.reduce((sum, wave) => sum + wave.credits, 0);
	const total = toNumber(mission.startingCurrency) + waveCredits;
	return (
		<dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 text-sm">
			{summaries.map((wave, i) => (
				<div className="contents" key={wave.id}>
					<dt className="text-muted-foreground">
						Wave {i + 1}: {wave.robots} robots
						{wave.tanks > 0 ? `, ${wave.tanks} tanks` : ""}
					</dt>
					<dd className="text-right tabular-nums">${wave.credits}</dd>
				</div>
			))}
			<dt className="pt-1 font-semibold">Credits by the last wave</dt>
			<dd className="pt-1 text-right font-semibold tabular-nums">${total}</dd>
		</dl>
	);
}

function CheckList() {
	const scene = useMissionScene();
	const { show } = useOpenSettings();
	// The same message can come up twice, so each row is keyed by its place.
	const checks = useMemo(
		() =>
			scene.checks.map((check, place) => ({
				...check,
				key: `${place}:${check.message}`,
			})),
		[scene.checks]
	);
	if (checks.length === 0) {
		return (
			<p className="flex items-center gap-2 text-sm">
				<CircleCheckIcon className="size-4 shrink-0 text-success" />
				No problems found.
			</p>
		);
	}
	return (
		<ul className="grid max-h-64 gap-1.5 overflow-y-auto text-sm">
			{checks.map((check) => (
				<li
					className="flex flex-wrap items-center gap-x-2 gap-y-1"
					key={check.key}
				>
					<span className="flex min-w-0 flex-1 basis-40 items-start gap-2">
						<CheckIcon className="mt-0.5" level={check.level} />
						<span className="wrap-anywhere min-w-0">{check.message}</span>
					</span>
					{check.waveId || check.entryId ? (
						<Button
							className={cn("shrink-0", TOUCH_ROW)}
							onClick={() => show(check)}
							size="sm"
							variant="ghost"
						>
							Show me
						</Button>
					) : null}
					<FixButton check={check} />
				</li>
			))}
		</ul>
	);
}

export function ChecksPanel({ mission }: { mission: Mission }) {
	const text = useMemo(() => exportPop(mission), [mission]);
	const fileName = popFileName(mission);
	const { copied, copy } = useCopied();
	return (
		<Card>
			<CardHeader>
				<CardTitle aria-level={2} role="heading">
					Check and export
				</CardTitle>
				<CardDescription>
					Put the file in tf/scripts/population on the server.
				</CardDescription>
			</CardHeader>
			<CardContent className="grid gap-4">
				<WaveTotals mission={mission} />
				<CheckList />
				<p className="break-all text-muted-foreground text-xs">{fileName}</p>
				<div className="-mt-2 flex flex-wrap gap-2">
					<Button
						className={TOUCH_ROW}
						onClick={() => download(fileName, text)}
						size="sm"
					>
						<DownloadIcon data-icon="inline-start" />
						Download .pop
					</Button>
					<Button
						className={TOUCH_ROW}
						onClick={() => copy(text)}
						size="sm"
						variant="outline"
					>
						<CopyCheckIcon copied={copied} />
						{copied ? "Copied" : "Copy"}
					</Button>
				</div>
				<pre
					className="max-h-80 overflow-auto rounded-lg bg-muted/50 p-3 font-sans text-xs leading-relaxed"
					// biome-ignore lint/a11y/noNoninteractiveTabindex: a scroll box must take focus to scroll with the keyboard.
					tabIndex={0}
				>
					{text}
				</pre>
			</CardContent>
		</Card>
	);
}

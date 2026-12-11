"use client";

// Step 1: the HUD's name, a preset to start from (each drawn on the game
// screen as it looks), a layout file to open or save, and starting over.

import type { HudPreset } from "@hype/tf-hud";
import { findScreen, HUD_PRESETS } from "@hype/tf-hud";
import type { HudDefaults } from "@hype/tf-hud/server";
import { Button } from "@hype/ui/components/button";
import { FileDownIcon, FileUpIcon } from "lucide-react";
import { useMemo, useRef, useState } from "react";

import { saveFile } from "@/lib/tf2/hud/api";
import { screenPanels } from "@/lib/tf2/hud/frames";
import { emptyLayout, setName } from "@/lib/tf2/hud/layout";
import { layoutFile, readLayout } from "@/lib/tf2/hud/layout-file";
import { ratioValue } from "@/lib/tf2/hud/look";
import { START_STATE } from "@/lib/tf2/hud/moment";

import { SfmStep } from "../sfm/sfm-step";
import { HudBoard } from "./board";
import { TextField } from "./fields";
import { stepNumber } from "./steps";
import type { BuilderState } from "./use-builder-state";

const NAME_MAX = 48;
const GAME = findScreen("game");

function PresetCard({
	defaults,
	onPick,
	preset,
}: {
	defaults: HudDefaults;
	onPick: () => void;
	preset: HudPreset;
}) {
	const { layout } = preset;
	const ratio = ratioValue(layout.ratio);
	const elements = useMemo(
		() => screenPanels(GAME, defaults, layout, ratio),
		[defaults, layout, ratio]
	);
	return (
		<button
			className="group bg-card hover:bg-accent focus-visible:ring-ring min-w-0 overflow-hidden rounded-xl text-left transition-colors outline-none focus-visible:ring-3"
			onClick={onPick}
			type="button"
		>
			<HudBoard
				ctx={{ layout, screen: GAME.id, state: START_STATE }}
				elements={elements}
				label={`${layout.name} on the game screen`}
				ratio={ratio}
				screen={GAME}
			/>
			<span className="block p-2.5">
				<span className="font-display block leading-tight font-extrabold uppercase">
					{layout.name}
				</span>
				<span className="text-muted-foreground mt-0.5 line-clamp-2 block text-xs">
					{preset.description}
				</span>
			</span>
		</button>
	);
}

/** Opens a layout file; says why when the file is not a layout. */
function OpenLayout({ onOpen }: { onOpen: BuilderState["load"] }) {
	const input = useRef<HTMLInputElement>(null);
	const [problem, setProblem] = useState<string>();
	return (
		<>
			<input
				accept=".json,application/json"
				className="hidden"
				onChange={async (event) => {
					const file = event.target.files?.[0];
					event.target.value = "";
					if (!file) {
						return;
					}
					const read = readLayout(await file.text());
					setProblem(read.ok ? undefined : read.error);
					if (read.ok) {
						onOpen(read.layout);
					}
				}}
				ref={input}
				type="file"
			/>
			<Button onClick={() => input.current?.click()} variant="outline">
				<FileUpIcon />
				Open layout
			</Button>
			{problem ? (
				<p className="text-destructive w-full text-sm" role="alert">
					{problem}
				</p>
			) : null}
		</>
	);
}

export function StartStep({
	defaults,
	state,
}: {
	defaults: HudDefaults;
	state: BuilderState;
}) {
	const { edit, layout, load } = state;
	return (
		<SfmStep n={stepNumber("Start")} title="Start">
			<TextField
				label="Name"
				maxLength={NAME_MAX}
				onChange={(name) => {
					const trimmed = name.trim();
					if (trimmed) {
						edit((current) => setName(current, trimmed));
					}
				}}
				value={layout.name}
			/>
			<div className="grid grid-cols-2 gap-2">
				{HUD_PRESETS.map((preset) => (
					<PresetCard
						defaults={defaults}
						key={preset.id}
						onPick={() => load(preset.layout)}
						preset={preset}
					/>
				))}
			</div>
			<div className="flex flex-wrap gap-2">
				<OpenLayout onOpen={load} />
				<Button
					onClick={() => {
						const file = layoutFile(layout);
						saveFile(file.blob, file.name);
					}}
					variant="outline"
				>
					<FileDownIcon />
					Save layout
				</Button>
				<Button
					className="ml-auto"
					onClick={() => load(emptyLayout())}
					variant="ghost"
				>
					Start over
				</Button>
			</div>
		</SfmStep>
	);
}

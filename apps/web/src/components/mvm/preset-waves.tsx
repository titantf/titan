"use client";

// Adds a wave out of one of Valve's missions to the open one (#1436).

import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { cn } from "@hype/ui/lib/utils";
import { CopyPlusIcon } from "lucide-react";
import { useState } from "react";

import type { Mission, Wave } from "@/lib/mvm/mission";
import { summarizeWave } from "@/lib/mvm/mission-checks";
import { addWave } from "@/lib/mvm/presets/pieces";
import { tallyFaces } from "@/lib/mvm/squad";

import { PRESET_CARD, PRESET_CARDS } from "./preset-missions";
import { PresetSource, usePresetTarget } from "./preset-source";
import { FaceTally } from "./robot-face";

const MAX_FACES = 8;

function WaveCards({
	onPick,
	source,
}: {
	onPick: (wave: Wave) => void;
	source: Mission;
}) {
	return (
		<div className={PRESET_CARDS} data-preset-waves="">
			{source.waves.map((wave, i) => (
				<button
					className={cn(PRESET_CARD, "flex flex-col gap-2 p-3")}
					key={wave.id}
					onClick={() => onPick(wave)}
					type="button"
				>
					<span className="font-semibold">Wave {i + 1}</span>
					<span className="flex-1">
						<FaceTally
							max={MAX_FACES}
							tally={tallyFaces(wave.spawns, source.templates)}
						/>
					</span>
					<span className="text-muted-foreground text-xs tabular-nums">
						{summarizeWave(wave).credits} credits
					</span>
				</button>
			))}
		</div>
	);
}

/** The last card of the wave strip. */
export function AddPresetWave({ onAdded }: { onAdded: (id: string) => void }) {
	const target = usePresetTarget();
	const [open, setOpen] = useState(false);
	if (!target) {
		return null;
	}
	const add = (source: Mission, wave: Wave) => {
		const { id, mission } = addWave(target.mission, source, wave);
		setOpen(false);
		target.onChange(mission);
		onAdded(id);
	};
	return (
		<>
			<Button
				className="h-auto min-h-32 w-28 flex-col whitespace-normal rounded-xl"
				onClick={() => setOpen(true)}
				variant="secondary"
			>
				<CopyPlusIcon />
				Add from a preset
			</Button>
			<Dialog onOpenChange={setOpen} open={open}>
				<DialogContent className="sm:max-w-2xl">
					<DialogHeader>
						<DialogTitle>Add a wave from a preset</DialogTitle>
						<DialogDescription>
							Pick a Valve mission, then the wave to copy.
						</DialogDescription>
					</DialogHeader>
					<PresetSource map={target.mission.map}>
						{(source) => (
							<WaveCards onPick={(wave) => add(source, wave)} source={source} />
						)}
					</PresetSource>
				</DialogContent>
			</Dialog>
		</>
	);
}

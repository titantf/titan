"use client";

// The call sheet: the four choices of Easy SFM. Set, cast, moment and look
// are all a film needs; the stage fills in the rest. The set and the cast's
// wardrobe come in as parts of their own.

import type { ClipCategory, ClipInfo, LookId, TfClass } from "@hype/tf-stage";
import { CLIP_CATEGORIES, LOOK_IDS, LOOKS } from "@hype/tf-stage";
import type { ReactNode } from "react";
import { useState } from "react";

import { SkeletonOf } from "@/components/site/skullet";

import { Choice } from "../choice";
import { ClassPicker } from "../class-picker";
import { clipLength } from "./sfm-scene";
import { SfmStep } from "./sfm-step";
import type { ScriptState } from "./use-sfm-stage";

const CATEGORY_NAMES: Readonly<Record<ClipCategory, string>> = {
	gesture: "Gestures",
	move: "Moves",
	partner: "Partner taunts",
	pose: "Poses",
	stance: "Stances",
	taunt: "Taunts",
};

/** The clips the Moment step's skeleton is measured from while the class's
 * real ones are read; never shown. Every class has all six kinds (two rows
 * of drawer names) and opens on a drawer three rows tall, so this one does. */
const SAMPLE_CLIPS: readonly ClipInfo[] = [
	...Array.from({ length: 5 }, (_, n) => ({
		category: "stance" as const,
		length: 4,
		loop: false,
		name: `sample-${n}`,
		title: "Clip name",
	})),
	...CLIP_CATEGORIES.filter((category) => category !== "stance").map(
		(category) => ({
			category,
			length: 4,
			loop: false,
			name: `sample-${category}`,
			title: "Clip name",
		})
	),
];

function Moments({
	clip,
	clips,
	onClip,
	script,
}: {
	clip: ClipInfo | undefined;
	clips: readonly ClipInfo[];
	onClip: (name: string) => void;
	script: ScriptState;
}) {
	if (script === "failed") {
		return (
			<p className="text-muted-foreground text-sm">
				This merc's moves didn't load. Pick another class or reload.
			</p>
		);
	}
	return (
		<SkeletonOf
			data={clips.length > 0 ? clips : null}
			label="Reading the script"
			sample={SAMPLE_CLIPS}
		>
			{(list, isSample) => (
				<MomentChoices
					clip={isSample ? undefined : clip}
					clips={list}
					onClip={onClip}
				/>
			)}
		</SkeletonOf>
	);
}

function MomentChoices({
	clip,
	clips,
	onClip,
}: {
	clip: ClipInfo | undefined;
	clips: readonly ClipInfo[];
	onClip: (name: string) => void;
}) {
	const [picked, setPicked] = useState<ClipCategory | null>(null);
	const categories = CLIP_CATEGORIES.filter((category) =>
		clips.some((entry) => entry.category === category)
	);
	// The open drawer: the one picked, else the one the playing clip is in.
	const open =
		categories.find((category) => category === picked) ??
		clip?.category ??
		categories[0];

	return (
		<div className="space-y-3">
			{categories.length > 1 ? (
				<fieldset aria-label="Kind of clip" className="flex flex-wrap gap-1.5">
					{categories.map((id) => (
						<Choice
							className="h-8 rounded-full px-3 font-medium text-sm"
							key={id}
							on={id === open}
							onClick={() => setPicked(id)}
						>
							{CATEGORY_NAMES[id]}
						</Choice>
					))}
				</fieldset>
			) : null}
			<div className="grid max-h-64 grid-cols-2 gap-1.5 overflow-y-auto pr-1">
				{clips
					.filter((entry) => entry.category === open)
					.map((entry) => (
						<Choice
							className="flex items-center justify-between gap-2 px-3 py-2 text-left text-sm"
							key={entry.name}
							on={entry.name === clip?.name}
							onClick={() => onClip(entry.name)}
						>
							<span className="truncate font-medium">{entry.title}</span>
							<span className="shrink-0 text-xs opacity-75">
								{clipLength(entry)}
							</span>
						</Choice>
					))}
			</div>
		</div>
	);
}

export function SfmSheet({
	clip,
	clips,
	cls,
	look,
	onClass,
	onClip,
	onLook,
	script,
	stands,
	wardrobe,
}: {
	clip: ClipInfo | undefined;
	/** Every clip the class can play. Empty while the stage reads them. */
	clips: readonly ClipInfo[];
	cls: TfClass;
	look: LookId;
	onClass: (cls: TfClass) => void;
	onClip: (name: string) => void;
	onLook: (look: LookId) => void;
	/** Where reading the class's clips stands. */
	script: ScriptState;
	/** Step 1: the maps' spots and the studio sets. */
	stands: ReactNode;
	/** What the merc wears and where else a loadout can come from. */
	wardrobe: ReactNode;
}) {
	return (
		<div className="space-y-3">
			<SfmStep n={1} title="Set">
				{stands}
			</SfmStep>

			<SfmStep n={2} title="Cast">
				<ClassPicker at={cls} className="sm:grid-cols-3" onPick={onClass} />
				{wardrobe}
			</SfmStep>

			<SfmStep n={3} title="Moment">
				<Moments clip={clip} clips={clips} onClip={onClip} script={script} />
			</SfmStep>

			<SfmStep n={4} title="Look">
				<fieldset aria-label="Look" className="grid grid-cols-2 gap-1.5">
					{LOOK_IDS.map((id) => (
						<Choice
							className="px-3 py-2.5 text-left"
							key={id}
							on={id === look}
							onClick={() => onLook(id)}
						>
							<span className="block font-display font-extrabold text-base uppercase leading-tight">
								{LOOKS[id].name}
							</span>
							<span className="block text-xs opacity-80">{LOOKS[id].note}</span>
						</Choice>
					))}
				</fieldset>
			</SfmStep>
		</div>
	);
}

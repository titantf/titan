"use client";

// Where he looks: wherever his moves have him look, into the camera, or
// his head aimed by hand. Aiming makes a drag on him turn his head; the
// arrows nudge it a step. A head only turns as far as a neck goes.

import type { EditTool, SceneGaze } from "@hype/tf-stage";
import { GAZE_PITCH, GAZE_YAW } from "@hype/tf-stage";
import { Button } from "@hype/ui/components/button";
import {
	ChevronDownIcon,
	ChevronLeftIcon,
	ChevronRightIcon,
	ChevronUpIcon,
} from "lucide-react";

import { Choice } from "../choice";

type Turn = Extract<SceneGaze, { at: "turn" }>;

export type LookId = "moves" | "camera" | "aim";

const LOOKS: readonly { id: LookId; name: string }[] = [
	{ id: "moves", name: "With his moves" },
	{ id: "camera", name: "Into the camera" },
	{ id: "aim", name: "Aim his head" },
];

/** One nudge of the arrows, in radians. */
const NUDGE = 0.2;

export function lookOf(gaze: SceneGaze | null): LookId {
	if (gaze?.at === "camera") {
		return "camera";
	}
	return gaze ? "aim" : "moves";
}

/** The gaze a look choice starts from, and the tool a drag on him uses. */
export function lookStart(
	id: LookId,
	now: SceneGaze | null
): { gaze: SceneGaze | null; tool: EditTool } {
	if (id === "camera") {
		return { gaze: { at: "camera" }, tool: "move" };
	}
	if (id === "aim") {
		return {
			gaze: now?.at === "turn" ? now : { at: "turn", pitch: 0, yaw: 0 },
			tool: "look",
		};
	}
	return { gaze: null, tool: "move" };
}

const clamp = (value: number, limit: number) =>
	Math.round(Math.min(limit, Math.max(-limit, value)) * 100) / 100;

function nudged(turn: Turn, yaw: number, pitch: number): Turn {
	return {
		at: "turn",
		pitch: clamp(turn.pitch + pitch, GAZE_PITCH),
		yaw: clamp(turn.yaw + yaw, GAZE_YAW),
	};
}

export function SfmGaze({
	disabled,
	facesCamera,
	gaze,
	onGaze,
	onLook,
}: {
	disabled: boolean;
	/** True while he faces the camera: his left is then the frame's right. */
	facesCamera: boolean;
	gaze: SceneGaze | null;
	/** A new gaze from the arrows. */
	onGaze: (gaze: SceneGaze) => void;
	onLook: (look: LookId) => void;
}) {
	const look = lookOf(gaze);
	const turn = gaze?.at === "turn" ? gaze : null;
	// The arrows go the way of the frame: facing the camera, his left (more
	// yaw) is the frame's right.
	const across = facesCamera ? NUDGE : -NUDGE;
	const nudges = [
		{ by: [-across, 0], icon: ChevronLeftIcon, name: "Look left" },
		{ by: [across, 0], icon: ChevronRightIcon, name: "Look right" },
		{ by: [0, NUDGE], icon: ChevronUpIcon, name: "Look up" },
		{ by: [0, -NUDGE], icon: ChevronDownIcon, name: "Look down" },
	] as const;
	return (
		<div className="flex flex-wrap items-center gap-x-3 gap-y-2">
			<fieldset
				aria-label="Where he looks"
				className="bg-card flex max-w-full gap-1 rounded-lg p-0.5"
			>
				{LOOKS.map((entry) => (
					<Choice
						// On a narrow phone a name takes two lines: the choice grows
						// with it and is never cut.
						className="h-auto min-h-8 flex-1 bg-transparent px-2.5 py-1 text-sm leading-tight font-medium sm:flex-none"
						disabled={disabled}
						key={entry.id}
						on={look === entry.id}
						onClick={() => onLook(entry.id)}
					>
						{entry.name}
					</Choice>
				))}
			</fieldset>
			{turn ? (
				<span className="flex items-center gap-1">
					{nudges.map(({ by, icon: Icon, name }) => (
						<Button
							aria-label={name}
							disabled={disabled}
							key={name}
							onClick={() => onGaze(nudged(turn, by[0], by[1]))}
							size="icon-sm"
							title={name}
							variant="secondary"
						>
							<Icon aria-hidden />
						</Button>
					))}
				</span>
			) : null}
		</div>
	);
}

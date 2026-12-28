"use client";

// Blocking: where the merc stands, which way he faces and where he looks,
// by hand. On the stage he is dragged over the floor, the film's camera is
// swung and the set is looked round; under it sit the turn dial, the look
// choices and the way back to the set's own spot.

import { normalizeFacing, TURN_STEP, type ViewId } from "@hype/tf-stage";
import { Button } from "@hype/ui/components/button";
import {
	CheckIcon,
	Redo2Icon,
	Rotate3dIcon,
	RotateCcwIcon,
	ScanFaceIcon,
	Undo2Icon,
	VideoIcon,
} from "lucide-react";
import { type ReactNode, useState } from "react";

import { Choice } from "@/components/tf2/choice";
import { SfmDial } from "./sfm-dial";
import { isOnTheSpot, type Mark, metresLabel, metresOff } from "./sfm-mark";
import type { Stand } from "./sfm-sets";

const VIEWS: readonly { icon: typeof VideoIcon; id: ViewId; name: string }[] = [
	{ icon: VideoIcon, id: "shot", name: "Film camera" },
	{ icon: Rotate3dIcon, id: "free", name: "Look around" },
];

/** One line of how the stage is worked now, for a mouse and for a finger. */
const HINTS: Readonly<
	Record<ViewId | "aim", { finger: string; mouse: string }>
> = {
	aim: {
		finger: "Drag him to aim his head.",
		mouse: "Drag him to aim his head. Drag the set to swing the camera.",
	},
	free: {
		finger: "One finger looks round. Pinch to zoom.",
		mouse: "Drag to look round. Scroll to zoom. Right-drag to slide.",
	},
	shot: {
		finger: "Drag him or the set. Pinch to zoom.",
		mouse:
			"Drag him to move. Drag the set to swing the camera. Scroll to zoom.",
	},
};

/** What lies over the stage: which camera looks at it, and how it is
 * worked until he has been moved once. Presses pass through to the stage. */
export function SfmStageTools({
	aiming,
	hint,
	onKeep,
	onView,
	shot,
	view,
}: {
	/** True while a drag on him aims his head. */
	aiming: boolean;
	/** Shows the line of how the stage is worked. */
	hint: boolean;
	/** Makes the view looked round to the film's shot. */
	onKeep: () => void;
	onView: (view: ViewId) => void;
	/** The shot worked on, from 1. */
	shot: number;
	view: ViewId;
}) {
	const how = HINTS[view === "shot" && aiming ? "aim" : view];
	return (
		<>
			{view === "free" ? (
				<Button
					className="absolute top-3 left-3 bg-black/60 text-white hover:bg-black/80"
					onClick={onKeep}
					variant="ghost"
				>
					<CheckIcon aria-hidden />
					Use as shot {shot}
				</Button>
			) : null}
			<fieldset
				aria-label="Camera"
				className="absolute top-3 right-3 flex gap-1 rounded-xl bg-black/60 p-1"
			>
				{VIEWS.map(({ icon: Icon, id, name }) => (
					<Choice
						className="flex h-8 items-center gap-1.5 bg-transparent px-2.5 font-medium text-sm text-white/80 hover:bg-white/15 hover:text-white aria-pressed:bg-white aria-pressed:text-black"
						key={id}
						on={id === view}
						onClick={() => onView(id)}
					>
						<Icon aria-hidden className="size-4" />
						<span className="max-sm:sr-only">{name}</span>
					</Choice>
				))}
			</fieldset>
			{hint ? (
				<p className="pointer-events-none absolute inset-x-2 bottom-2 text-center sm:inset-x-3 sm:bottom-3">
					<span className="inline-block rounded-lg bg-black/60 px-2 py-1 font-medium text-white text-xs sm:px-2.5 sm:py-1.5 sm:text-sm">
						<span className="[@media(pointer:coarse)]:hidden">{how.mouse}</span>
						<span className="hidden [@media(pointer:coarse)]:inline">
							{how.finger}
						</span>
					</span>
				</p>
			) : null}
		</>
	);
}

/** The bar under the stage: turn him, face him into the lens, and put him
 * back on the set's spot. */
export function SfmBlocking({
	cameraSide,
	children,
	disabled,
	mark,
	onReset,
	onTurn,
	stand,
}: {
	/** The way round him the shot on screen has its camera, in radians. */
	cameraSide: number;
	/** A row under the bar: where he looks. */
	children?: ReactNode;
	/** True until the merc is on the stage. */
	disabled: boolean;
	mark: Mark;
	onReset: () => void;
	/** `done` is false while the dial is still held. */
	onTurn: (facing: number, done: boolean) => void;
	stand: Stand;
}) {
	// The dial's own facing while it is held: the stage turns him at once,
	// the call sheet only hears of it when the dial is let go.
	const [held, setHeld] = useState<number | null>(null);
	const off = metresOff(mark);
	const step = (by: number) => onTurn(normalizeFacing(mark.facing + by), true);
	const turn = (facing: number, done: boolean) => {
		setHeld(done ? null : facing);
		onTurn(facing, done);
	};

	return (
		<div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl bg-muted/50 p-1.5 pr-3">
			<SfmDial
				cameraSide={cameraSide}
				disabled={disabled}
				facing={held ?? mark.facing}
				onTurn={turn}
			/>
			<div className="flex items-center gap-1.5">
				<Button
					aria-label="Turn left"
					disabled={disabled}
					onClick={() => step(-TURN_STEP)}
					size="icon"
					variant="secondary"
				>
					<Undo2Icon aria-hidden />
				</Button>
				<Button
					aria-label="Turn right"
					disabled={disabled}
					onClick={() => step(TURN_STEP)}
					size="icon"
					variant="secondary"
				>
					<Redo2Icon aria-hidden />
				</Button>
				<Button
					disabled={disabled}
					onClick={() => onTurn(cameraSide, true)}
					variant="secondary"
				>
					<ScanFaceIcon aria-hidden />
					Face camera
				</Button>
			</div>
			<div className="ml-auto flex items-center gap-2">
				{off >= 0.05 ? (
					<output className="text-muted-foreground text-sm tabular-nums">
						{metresLabel(off)} from {stand.map ? stand.place : "centre"}
					</output>
				) : null}
				<Button
					disabled={disabled || isOnTheSpot(mark)}
					onClick={onReset}
					variant="ghost"
				>
					<RotateCcwIcon aria-hidden />
					Reset
				</Button>
			</div>
			{children ? <div className="basis-full pl-1.5">{children}</div> : null}
		</div>
	);
}

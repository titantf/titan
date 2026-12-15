"use client";

// The camera bar: the shot being worked on, its angle, how close it is and
// through which lens, and buttons that swing the camera round him. The same
// moves work on the stage itself: drag the set to swing, scroll to zoom.

import type { CameraMove, CameraPreset } from "@hype/tf-stage";
import { Button } from "@hype/ui/components/button";
import { NativeSelect } from "@hype/ui/components/native-select";
import {
	ArrowDownIcon,
	ArrowLeftIcon,
	ArrowRightIcon,
	ArrowUpIcon,
	FocusIcon,
	MinusIcon,
	PlusIcon,
	RotateCcwIcon,
} from "lucide-react";

import { Choice } from "../choice";
import { LEAD } from "./sfm-mark";
import {
	ANGLES,
	handOn,
	isPlainShot,
	LENSES,
	type LensId,
	type ReelShot,
	ZOOM_STEP,
} from "./sfm-shots";

/** A swing step of the arrow buttons, in radians. */
const SWING = Math.PI / 12;
/** How far Raise and Lower take the camera up or down, in metres. */
const LIFT = 0.15;

/** "1.5x" for a zoom. */
function zoomLabel(zoom: number): string {
	return `${zoom.toFixed(zoom < 10 && zoom % 1 !== 0 ? 1 : 0)}x`;
}

const SWINGS: readonly {
	icon: typeof ArrowLeftIcon;
	move: CameraMove;
	name: string;
}[] = [
	{ icon: ArrowLeftIcon, move: { orbit: [-SWING, 0] }, name: "Swing left" },
	{ icon: ArrowRightIcon, move: { orbit: [SWING, 0] }, name: "Swing right" },
	{ icon: ArrowUpIcon, move: { height: LIFT }, name: "Raise" },
	{ icon: ArrowDownIcon, move: { height: -LIFT }, name: "Lower" },
];

export function SfmCamera({
	at,
	disabled,
	onAngle,
	onLens,
	onMove,
	onReset,
	onZoom,
	shot,
	standId,
}: {
	/** The shot's place in the reel, from 0. */
	at: number;
	/** True until the merc is on the stage. */
	disabled: boolean;
	onAngle: (angle: CameraPreset) => void;
	onLens: (lens: LensId) => void;
	onMove: (move: CameraMove) => void;
	onReset: () => void;
	onZoom: (zoom: number) => void;
	shot: ReelShot;
	standId: string;
}) {
	const hand = handOn(shot, standId);
	return (
		<fieldset
			aria-label={`Camera of shot ${at + 1}`}
			className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl bg-muted/50 p-1.5 pr-3"
		>
			<span className="flex items-center gap-2">
				<b className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary font-display font-extrabold text-primary-foreground">
					{at + 1}
				</b>
				<NativeSelect
					aria-label="Angle"
					className="w-40"
					disabled={disabled}
					onChange={(event) => onAngle(event.target.value as CameraPreset)}
					value={hand ? "" : shot.angle}
				>
					{hand ? <option value="">Your camera</option> : null}
					{ANGLES.map((angle) => (
						<option key={angle.id} value={angle.id}>
							{angle.name}
						</option>
					))}
				</NativeSelect>
			</span>

			<span className="flex min-w-48 flex-1 items-center gap-1.5">
				<Button
					aria-label="Zoom out"
					disabled={disabled}
					onClick={() => onZoom(shot.zoom / ZOOM_STEP)}
					size="icon"
					variant="secondary"
				>
					<MinusIcon aria-hidden />
				</Button>
				<input
					aria-label="Zoom"
					aria-valuetext={zoomLabel(shot.zoom)}
					className="h-1.5 min-w-0 flex-1 cursor-pointer accent-primary disabled:cursor-default"
					disabled={disabled}
					max={3}
					min={-2}
					onChange={(event) => onZoom(2 ** Number(event.target.value))}
					step={0.05}
					type="range"
					value={Math.log2(shot.zoom)}
				/>
				<Button
					aria-label="Zoom in"
					disabled={disabled}
					onClick={() => onZoom(shot.zoom * ZOOM_STEP)}
					size="icon"
					variant="secondary"
				>
					<PlusIcon aria-hidden />
				</Button>
				<output className="w-10 shrink-0 text-right text-muted-foreground text-sm tabular-nums">
					{zoomLabel(shot.zoom)}
				</output>
			</span>

			<fieldset
				aria-label="Lens"
				className="flex gap-1 rounded-lg bg-card p-0.5"
			>
				{LENSES.map((lens) => (
					<Choice
						className="h-8 bg-transparent px-2.5 font-medium text-sm"
						disabled={disabled}
						key={lens.id}
						on={shot.lens === lens.id}
						onClick={() => onLens(lens.id)}
					>
						{lens.name}
					</Choice>
				))}
			</fieldset>

			<span className="flex items-center gap-1">
				{SWINGS.map(({ icon: Icon, move, name }) => (
					<Button
						aria-label={name}
						disabled={disabled}
						key={name}
						onClick={() => onMove(move)}
						size="icon"
						title={name}
						variant="secondary"
					>
						<Icon aria-hidden />
					</Button>
				))}
				<Button
					disabled={disabled}
					onClick={() => onMove({ focus: LEAD })}
					title="Put him in the middle of the frame"
					variant="secondary"
				>
					<FocusIcon aria-hidden />
					Centre him
				</Button>
			</span>

			<Button
				className="ml-auto"
				disabled={disabled || isPlainShot(shot, standId)}
				onClick={onReset}
				variant="ghost"
			>
				<RotateCcwIcon aria-hidden />
				Reset shot
			</Button>
		</fieldset>
	);
}

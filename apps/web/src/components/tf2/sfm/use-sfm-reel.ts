"use client";

// The film's shots and the one being worked on: its angle, zoom and lens,
// and its camera when it was put somewhere by hand (on the stage, or with
// the camera bar's buttons). Each change shows on the stage at once.

import type { CameraMove, CameraPreset, SfmStage, Shot } from "@hype/tf-stage";
import { useCallback, useRef, useState } from "react";

import type { Mark } from "./sfm-mark";
import {
	clampZoom,
	freshShot,
	keptShot,
	type LensId,
	lensFov,
	nextShot,
	type ReelShot,
} from "./sfm-shots";

export interface Reel {
	add: () => void;
	/** The shot worked on, its place in the reel. */
	at: number;
	/** The film's camera was moved on the stage: it becomes this shot. */
	keep: (shot: Shot) => void;
	/** Swings, slides or frames the shot's camera by a button. */
	move: (move: CameraMove) => void;
	pick: (index: number) => void;
	reel: readonly ReelShot[];
	remove: (index: number) => void;
	/** Back to its angle as it opened. */
	reset: () => void;
	setAngle: (angle: CameraPreset) => void;
	setLens: (lens: LensId) => void;
	setZoom: (zoom: number) => void;
	shot: ReelShot;
}

export function useReel(
	stage: SfmStage | null,
	standId: string,
	mark: Mark
): Reel {
	const [reel, setReel] = useState<readonly ReelShot[]>([
		freshShot("three-quarter"),
	]);
	const [picked, setPicked] = useState(0);
	const at = Math.min(picked, reel.length - 1);
	const shot = reel[at] ?? freshShot("three-quarter");
	// A button's own move also reaches the stage's camera watcher: it is
	// kept once, by the button.
	const moving = useRef<boolean>(false);

	const change = useCallback(
		(edit: (shot: ReelShot) => ReelShot) =>
			setReel((now) =>
				now.map((entry, index) => (index === at ? edit(entry) : entry))
			),
		[at]
	);

	const keep = useCallback(
		(moved: Shot) => {
			if (moving.current) {
				return;
			}
			const kept = stage?.keepShot(at) ?? moved;
			change((entry) => keptShot(entry, kept, standId, mark));
		},
		[at, change, mark, stage, standId]
	);

	/** Moves the shot's camera on the stage and keeps it as this shot;
	 * `lens` names the lens the move put on. */
	const moveBy = useCallback(
		(cameraMove: CameraMove, lens?: LensId) => {
			if (!stage?.scene) {
				return;
			}
			moving.current = true;
			try {
				stage.moveCamera(cameraMove);
				const kept = stage.keepShot(at);
				if (kept) {
					change((entry) => keptShot(entry, kept, standId, mark, lens));
				}
			} finally {
				moving.current = false;
			}
		},
		[at, change, mark, stage, standId]
	);
	const move = useCallback(
		(cameraMove: CameraMove) => moveBy(cameraMove),
		[moveBy]
	);

	/** Every lens goes on through the stage's camera (moveCamera), which
	 * steps in or back so he stays as big. Before the stage has a scene,
	 * the shot only notes it; its camera key puts it on by the same rule. */
	const setLens = useCallback(
		(lens: LensId) => {
			if (stage?.scene) {
				moveBy({ lens: lensFov(shot, lens) }, lens);
				return;
			}
			change((entry) => ({ ...entry, lens }));
		},
		[change, moveBy, shot, stage]
	);

	return {
		add: () => setReel((now) => [...now, nextShot(now)]),
		at,
		keep,
		move,
		pick: setPicked,
		reel,
		remove: (index) => {
			setReel((now) => now.filter((_, place) => place !== index));
			setPicked(0);
		},
		reset: () => change((entry) => freshShot(entry.angle)),
		setAngle: (angle) => change(() => freshShot(angle)),
		setLens,
		setZoom: (zoom) => change((entry) => ({ ...entry, zoom: clampZoom(zoom) })),
		shot,
	};
}

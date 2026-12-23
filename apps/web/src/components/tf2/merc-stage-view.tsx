"use client";

// The 3D merc in React: a canvas that @hype/tf-stage draws a TF2 class on.
// The stage (and three.js with it) loads only once this is on screen. The
// canvas stays empty until the merc is in, or without WebGL; `onState` says
// which, and a merc that cannot be drawn is logged once (model-failure.ts).

import {
	createMercStage,
	hasWebGL,
	type MercSpec,
	type MercStage,
} from "@hype/tf-stage";
import { useEffect, useRef } from "react";

import { reportModelFailure } from "@/lib/model-failure";

export type MercStageState = "loading" | "ready" | "failed";

export function MercStageView({
	className,
	grounded = false,
	label,
	onState,
	spec,
}: {
	className?: string;
	/** His feet on the canvas's bottom edge (createMercStage's `grounded`),
	 * for a canvas that stands on something. Read when the canvas mounts. */
	grounded?: boolean;
	/** What the merc is, for screen readers. */
	label: string;
	onState: (state: MercStageState) => void;
	/** The merc to show; changing it swaps the merc once the new one is in. */
	spec: MercSpec;
}) {
	const canvasRef = useRef<HTMLCanvasElement>(null);
	const stageRef = useRef<Promise<MercStage | null> | null>(null);
	// The newest listener, without recreating the stage when it changes.
	const report = useRef(onState);
	const grounding = useRef(grounded);
	useEffect(() => {
		report.current = onState;
	}, [onState]);
	// The merc is swapped when what it is changes, not on every new object.
	const specKey = JSON.stringify(spec);

	useEffect(() => {
		const canvas = canvasRef.current;
		if (!canvas) {
			return;
		}
		if (!hasWebGL()) {
			report.current("failed");
			return;
		}
		let live = true;
		const failed = (reason: unknown) => {
			reportModelFailure("loadout merc", reason);
			report.current("failed");
		};
		const pending = createMercStage(canvas, {
			grounded: grounding.current,
			onState: (next, error) => {
				if (!live) {
					return;
				}
				if (next === "failed") {
					failed(`the merc's model did not load (${error})`);
				} else {
					report.current(next);
				}
			},
		}).catch((error: unknown) => {
			if (live) {
				failed(error);
			}
			return null;
		});
		stageRef.current = pending;
		return () => {
			live = false;
			stageRef.current = null;
			pending.then((stage) => stage?.dispose());
		};
	}, []);

	useEffect(() => {
		const next = JSON.parse(specKey) as MercSpec;
		stageRef.current?.then((stage) => stage?.setMerc(next));
	}, [specKey]);

	return (
		<canvas
			aria-label={`${label}. Drag to turn, click to jump.`}
			className={className}
			ref={canvasRef}
			role="img"
		/>
	);
}

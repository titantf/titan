"use client";

// The Easy SFM stage in React: a canvas @hype/tf-stage plays a scene on.
// The stage (and three.js with it) loads once this is on screen; the screen
// gets it through `onStage` and drives the clock and the exports.

import type { SfmStage, SfmStageOptions } from "@hype/tf-stage";
import { createSfmStage, hasWebGL } from "@hype/tf-stage";
import { useEffect, useRef } from "react";

import { reportModelFailure } from "@/lib/model-failure";

export type SfmStageState = "loading" | "ready" | "failed";

export function SfmStageView({
	className,
	label,
	onStage,
	onState,
	onTime,
}: {
	className?: string;
	/** What the scene is, for screen readers. */
	label: string;
	/** The stage once it is up, and null once it is gone. */
	onStage: (stage: SfmStage | null) => void;
	/** How the stage stands; while it loads a map, how much of it is in,
	 * from 0 to 1. */
	onState: (state: SfmStageState, progress?: number) => void;
	onTime?: SfmStageOptions["onTime"];
}) {
	const canvasRef = useRef<HTMLCanvasElement>(null);
	// The latest handlers, without recreating the stage when they change.
	const handlers = useRef({ onStage, onState, onTime });
	useEffect(() => {
		handlers.current = { onStage, onState, onTime };
	}, [onStage, onState, onTime]);

	useEffect(() => {
		const canvas = canvasRef.current;
		if (!canvas) {
			return;
		}
		if (!hasWebGL()) {
			handlers.current.onState("failed");
			return;
		}
		let live = true;
		const pending = createSfmStage(canvas, {
			onState: (next, progress) => {
				if (!live) {
					return;
				}
				if (next === "failed") {
					reportModelFailure("sfm stage", "a model of the scene did not load");
				}
				handlers.current.onState(next, progress);
			},
			onTime: (seconds) => live && handlers.current.onTime?.(seconds),
		})
			.then((stage) => {
				if (live) {
					handlers.current.onStage(stage);
				}
				return stage;
			})
			.catch((error: unknown) => {
				if (live) {
					reportModelFailure("sfm stage", error);
					handlers.current.onState("failed");
				}
				return null;
			});
		return () => {
			live = false;
			handlers.current.onStage(null);
			pending.then((stage) => stage?.dispose());
		};
	}, []);

	return (
		<canvas
			aria-label={label}
			className={className}
			ref={canvasRef}
			role="img"
		/>
	);
}

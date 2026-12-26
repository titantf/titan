"use client";

import { MOST_LOSSES, onContextLost } from "@hype/tf-stage";
import { cn } from "@hype/ui/lib/utils";
import {
	type Ref,
	useEffect,
	useImperativeHandle,
	useRef,
	useState,
} from "react";
import { ShowIn3dButton } from "@/components/site/show-in-3d";
import { useStill3d } from "@/hooks/use-lite";
import { prefersReducedMotion } from "@/lib/a11y";
import type { SafeOutcome, SafeStage } from "./stage";

export type { SafeOutcome } from "./stage";

export interface SafeHandle {
	/** A new safe arrived that nobody here opened or blew up. */
	arrive: () => void;
	/** The answer to the last `spin`; resolves when the safe has shown it. */
	react: (outcome: SafeOutcome) => Promise<void>;
	/** A code just went out: turn the dial to it. */
	spin: (code: number) => void;
	/** A wheel of the code (0 to 3) got a new digit: turn the dial to it. */
	turn: (digit: number, wheel: number) => void;
}

/**
 * The 3D safe of Break the Safe. three.js loads after the page, so the
 * first paint shows a drawing of it; without WebGL the drawing simply stays,
 * and in low performance mode until the player asks for the 3D safe.
 */
export function Safe3D({
	className,
	ref,
}: {
	className?: string;
	ref?: Ref<SafeHandle>;
}) {
	const host = useRef<HTMLDivElement>(null);
	const stage = useRef<SafeStage | null>(null);
	const { hold, offer, show } = useStill3d();
	const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
	/** How often the graphics were lost; each time the safe starts again. */
	const [losses, setLosses] = useState(0);

	useEffect(() => {
		const el = host.current;
		if (!el || hold) {
			return;
		}
		if (losses > MOST_LOSSES) {
			setState("failed");
			return;
		}
		setState("loading");
		let gone = false;
		let forget: (() => void) | undefined;
		const reduced = prefersReducedMotion();
		import("./stage")
			.then(({ createStage }) => {
				if (gone) {
					return;
				}
				const made = createStage(el, { reduced });
				stage.current = made;
				forget = onContextLost(made.canvas, () => setLosses(losses + 1));
				setState("ready");
			})
			.catch(() => {
				if (!gone) {
					setState("failed");
				}
			});
		return () => {
			gone = true;
			forget?.();
			stage.current?.dispose();
			stage.current = null;
		};
	}, [hold, losses]);

	useImperativeHandle(
		ref,
		() => ({
			arrive: () => stage.current?.arrive(),
			react: (outcome) => stage.current?.react(outcome) ?? Promise.resolve(),
			spin: (code) => stage.current?.spin(code),
			turn: (digit, wheel) => stage.current?.turn(digit, wheel),
		}),
		[]
	);

	return (
		<div
			className={cn("relative", className)}
			data-slot="safe-3d"
			data-state={state}
		>
			<div className="absolute inset-0" ref={host} />
			{state === "ready" && !hold ? null : (
				<div className="absolute inset-0 flex items-center justify-center">
					{/* biome-ignore lint/performance/noImgElement: a small static drawing, already sized */}
					<img
						alt=""
						className={cn(
							"h-3/5 w-auto object-contain",
							state === "loading" && !offer && "motion-safe:animate-pulse"
						)}
						decoding="async"
						draggable={false}
						height={256}
						src="/art/site/safe.svg"
						width={256}
					/>
				</div>
			)}
			{offer ? (
				<ShowIn3dButton
					className="inset-x-0 top-auto bottom-2"
					onClick={show}
				/>
			) : null}
		</div>
	);
}

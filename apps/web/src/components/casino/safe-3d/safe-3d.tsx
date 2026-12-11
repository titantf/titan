"use client";

import { cn } from "@hype/ui/lib/utils";
import { LockKeyholeIcon } from "lucide-react";
import type { Ref } from "react";
import { useEffect, useImperativeHandle, useRef, useState } from "react";
import type { SafeOutcome, SafeStage } from "./stage";

export type { SafeOutcome } from "./stage";

export interface SafeHandle {
	/** A new safe arrived that nobody here opened or blew up. */
	arrive: () => void;
	/** The answer to the last `spin`; resolves when the safe has shown it. */
	react: (outcome: SafeOutcome) => Promise<void>;
	/** A code just went out: turn the dial to it. */
	spin: (code: number) => void;
}

/**
 * The 3D safe of Break the Safe. three.js loads after the page, so the
 * first paint shows a plain lock; without WebGL the lock simply stays.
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
	const [state, setState] = useState<"loading" | "ready" | "failed">("loading");

	useEffect(() => {
		const el = host.current;
		if (!el) {
			return;
		}
		let gone = false;
		const reduced = window.matchMedia(
			"(prefers-reduced-motion: reduce)"
		).matches;
		import("./stage")
			.then(({ createStage }) => {
				if (gone) {
					return;
				}
				stage.current = createStage(el, { reduced });
				setState("ready");
			})
			.catch(() => {
				if (!gone) {
					setState("failed");
				}
			});
		return () => {
			gone = true;
			stage.current?.dispose();
			stage.current = null;
		};
	}, []);

	useImperativeHandle(
		ref,
		() => ({
			arrive: () => stage.current?.arrive(),
			react: (outcome) => stage.current?.react(outcome) ?? Promise.resolve(),
			spin: (code) => stage.current?.spin(code),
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
			{state === "ready" ? null : (
				<div className="absolute inset-0 flex items-center justify-center">
					<LockKeyholeIcon
						className={cn(
							"size-14 text-muted-foreground",
							state === "loading" && "motion-safe:animate-pulse"
						)}
					/>
				</div>
			)}
		</div>
	);
}

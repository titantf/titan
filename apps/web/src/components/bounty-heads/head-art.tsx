"use client";

// A bounty head (#52): the victim's head in the class and cosmetics they wore.
// `HeadArt` is the still for tiles, rows and shelves: one hidden stage draws
// them all (portraits.ts), so a page full of heads costs one 3D canvas.
// `HeadStage` is the head to turn by hand, one to a view. Both show the class
// silhouette until the head is in, and where 3D cannot be drawn.

import type { HeadLook } from "@hype/contracts/bounty-head";
import type { MercSpec } from "@hype/tf-stage";
import { cn } from "@hype/ui/lib/utils";
import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";

import { ClassIcon } from "@/components/servers/player-faces";
import { HEAD_SIZE, portraitOf } from "@/components/tf2/loadouts/portraits";
import type { MercStageState } from "@/components/tf2/merc-stage-view";
import { useReached } from "@/components/worn-look/use-reached";

import { useHeadSpec } from "./use-head-spec";

const MercStageView = dynamic(
	() => import("@/components/tf2/merc-stage-view").then((m) => m.MercStageView),
	{ loading: () => null, ssr: false }
);

/** The class silhouette: faint while the head is on its way. */
function Silhouette({ look, waiting }: { look: HeadLook; waiting: boolean }) {
	return (
		<span className="absolute inset-0 grid place-items-center">
			<ClassIcon
				className={cn(
					"size-3/5 text-muted-foreground",
					waiting && "opacity-30"
				)}
				tfClass={look.class}
			/>
		</span>
	);
}

/** The head as a still that fills its box. */
export function HeadArt({
	className,
	label,
	look,
}: {
	className?: string;
	/** Whose head it is, for screen readers. */
	label: string;
	look: HeadLook;
}) {
	const ref = useRef<HTMLSpanElement>(null);
	const { failed, spec } = useHeadSpec(look, useReached(ref));
	const [shot, setShot] = useState<{ key: string; url: string | null } | null>(
		null
	);
	// Drawn again when the head changes, not on every new object.
	const key = spec ? JSON.stringify(spec) : "";
	useEffect(() => {
		if (!key) {
			return;
		}
		let live = true;
		portraitOf(JSON.parse(key) as MercSpec).then((url) => {
			if (live) {
				setShot({ key, url });
			}
		});
		return () => {
			live = false;
		};
	}, [key]);
	const drawn = shot?.key === key ? shot : null;
	return (
		<span
			aria-label={label}
			className={cn("relative block size-full select-none", className)}
			ref={ref}
			role="img"
		>
			{drawn?.url ? (
				// biome-ignore lint/performance/noImgElement: a still drawn in this browser, as a blob address
				<img
					alt=""
					className="size-full object-contain"
					decoding="async"
					height={HEAD_SIZE}
					src={drawn.url}
					width={HEAD_SIZE}
				/>
			) : (
				<Silhouette look={look} waiting={!(failed || drawn)} />
			)}
		</span>
	);
}

/** The head in 3D, to turn by dragging. Fills its box. */
export function HeadStage({
	className,
	label,
	look,
}: {
	className?: string;
	label: string;
	look: HeadLook;
}) {
	const [stage, setStage] = useState<MercStageState>("loading");
	const { failed: noModels, spec } = useHeadSpec(look);
	const failed = noModels || stage === "failed";
	return (
		<div className={cn("relative size-full", className)}>
			{stage === "ready" && !failed ? null : (
				<Silhouette look={look} waiting={!failed} />
			)}
			{spec && !failed ? (
				<MercStageView
					className="absolute inset-0 size-full cursor-grab touch-pan-y active:cursor-grabbing"
					label={label}
					onState={setStage}
					spec={spec}
				/>
			) : null}
		</div>
	);
}

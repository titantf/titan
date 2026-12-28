"use client";

// A bounty head (#52): the victim's head in the class and cosmetics they wore.
// `HeadArt` is the still for tiles, rows and shelves: one hidden stage draws
// them all (portraits.ts), so a page full of heads costs one 3D canvas.
// `HeadStage` is the head to turn by hand, one to a view. Both show the class
// icon until the head is in, and the trophy picture of the item where
// 3D cannot be drawn. Low performance mode draws no still (it takes the 3D
// models too): tiles show the trophy, and the stage waits for a press.

import type { HeadLook } from "@hype/contracts/bounty-head";
import type { MercSpec } from "@hype/tf-stage";
import { cn } from "@hype/ui/lib/utils";
import { type ReactNode, useEffect, useRef, useState } from "react";

import { ClassIcon } from "@/components/core/class-icon";
import { useStageControl } from "@/components/items/inspect/stage-control";
import { ShowIn3dButton } from "@/components/site/show-in-3d";
import { HEAD_SIZE, portraitOf } from "@/components/tf2/loadouts/portraits";
import { MercStageView } from "@/components/tf2/merc-stage-late";
import type { MercStageState } from "@/components/tf2/merc-stage-view";
import { useReached } from "@/components/worn-look/use-reached";

import { useLite, useStill3d } from "@/hooks/use-lite";
import { useHeadSpec } from "./use-head-spec";

/** The faint class icon while the head is on its way. */
function ClassWait({ look }: { look: HeadLook }) {
	return (
		<span className="absolute inset-0 grid place-items-center">
			<ClassIcon
				className="size-2/5 max-h-12 max-w-12 opacity-40"
				tfClass={look.class}
			/>
		</span>
	);
}

/** The Bounty Head item's own picture: a head that cannot be drawn. */
function Trophy() {
	return (
		// biome-ignore lint/performance/noImgElement: a small static picture, no loader needed
		<img
			alt=""
			className="absolute inset-0 size-full object-contain"
			decoding="async"
			height={HEAD_SIZE}
			src="/art/items-256/bounty-head.webp"
			width={HEAD_SIZE}
		/>
	);
}

/**
 * The head as a still that fills its box. `size-full` is its size unless
 * `className` has another `size-*`: a box with a ratio goes around it.
 */
export function HeadArt({
	className,
	fallback = <Trophy />,
	label,
	look,
}: {
	className?: string;
	/** Shown when the head cannot be drawn. */
	fallback?: ReactNode;
	/** Whose head it is, for screen readers. */
	label: string;
	look: HeadLook;
}) {
	const ref = useRef<HTMLSpanElement>(null);
	const lite = useLite();
	const reached = useReached(ref);
	const { failed, spec } = useHeadSpec(look, reached && lite === false);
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
	const undrawn = lite || failed || drawn?.url === null;
	return (
		<span
			aria-label={label}
			className={cn("relative block size-full select-none", className)}
			ref={ref}
			role="img"
		>
			{undrawn ? fallback : null}
			{undrawn || drawn?.url ? null : <ClassWait look={look} />}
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
			) : null}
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
	// In the item viewer the 3D was asked for already.
	const control = useStageControl();
	const { hold, offer, show } = useStill3d(control !== null);
	const { failed: noModels, spec } = useHeadSpec(look, !hold);
	useEffect(() => {
		if (noModels) {
			control?.report("failed");
		}
	}, [control, noModels]);
	const failed = offer || noModels || stage === "failed";
	return (
		<div className={cn("relative size-full", className)}>
			{failed ? <Trophy /> : null}
			{failed || stage === "ready" ? null : <ClassWait look={look} />}
			{spec && !(failed || hold) ? (
				<MercStageView
					className="absolute inset-0 size-full cursor-grab touch-pan-y active:cursor-grabbing"
					label={label}
					onState={setStage}
					spec={spec}
				/>
			) : null}
			{offer ? (
				<ShowIn3dButton
					className="inset-x-0 top-auto bottom-0"
					onClick={show}
				/>
			) : null}
		</div>
	);
}

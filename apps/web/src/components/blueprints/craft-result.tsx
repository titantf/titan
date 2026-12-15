"use client";

import { Button, buttonVariants } from "@hype/ui/components/button";
import { HammerIcon } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef } from "react";

import { QualityTag } from "@/components/items/item-image";
import { countLabel } from "@/lib/format";

import { againText } from "./labels";
import type { CraftRecord } from "./types";

/**
 * Under the sheet once a craft is done: what was made, its marks, and what
 * to do next. It is announced to screen readers (`role="status"`) and takes
 * the focus, since the Craft button it replaces is gone.
 */
export function CraftResult({
	craft,
	viewerName,
	timesLeft,
	limit,
	onAgain,
	onBack,
}: {
	craft: CraftRecord;
	viewerName: string;
	/** How many more times this blueprint can be crafted right now. */
	timesLeft: number;
	/** Crafts left today, or null without a limit. */
	limit: number | null;
	onAgain: () => void;
	onBack: () => void;
}) {
	const box = useRef<HTMLDivElement>(null);
	useEffect(() => {
		box.current?.focus({ preventScroll: true });
	}, []);
	return (
		<div
			className="flex flex-wrap items-center gap-x-6 gap-y-4 rounded-2xl bg-card p-4 outline-none focus-visible:ring-3 focus-visible:ring-ring"
			ref={box}
			role="status"
			tabIndex={-1}
		>
			<div className="min-w-0 flex-1 basis-64 space-y-1">
				<p className="text-muted-foreground text-xs">You crafted</p>
				<p className="text-balance font-display font-extrabold text-2xl uppercase leading-none">
					{craft.quantity > 1 ? `${craft.quantity} × ` : ""}
					{craft.result.name}
				</p>
				<p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-muted-foreground text-xs">
					<QualityTag
						className="font-medium text-foreground"
						quality={craft.result.quality}
					/>
					<span>Crafted by {viewerName}</span>
					<span>{craft.tradable ? "Tradable" : "Untradable"}</span>
					<span>{countLabel(craft.destroyed.length, "item")} destroyed</span>
					{timesLeft > 0 ? null : <span>{againText(limit)}</span>}
				</p>
			</div>
			<div className="flex flex-wrap gap-2 max-sm:w-full">
				{timesLeft > 0 ? (
					<Button className="max-sm:flex-1" onClick={onAgain}>
						<HammerIcon data-icon="inline-start" />
						Craft again
					</Button>
				) : null}
				<Button
					className="max-sm:flex-1"
					onClick={onBack}
					variant={timesLeft > 0 ? "secondary" : "default"}
				>
					All blueprints
				</Button>
				<Link
					className={buttonVariants({ variant: "ghost" })}
					href="/inventory"
				>
					Open inventory
				</Link>
			</div>
		</div>
	);
}

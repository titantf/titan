"use client";

import { Button } from "@hype/ui/components/button";
import { keepFocusNear } from "@hype/ui/lib/focus-near";
import { cn } from "@hype/ui/lib/utils";
import { EraserIcon, Undo2Icon } from "lucide-react";
import Link from "next/link";
import type { MouseEvent, ReactNode } from "react";

import { measureBottomBar } from "@/components/site/bottom-bar";

/**
 * The bar with what the player can do now, kept in reach under the table.
 * `atEnd` is for a table in the right column or as wide as the page: the bar
 * reaches the corner of a wide window, and what floats there stands above it
 * (corner.css). On a phone
 * the announcement and the plus button hide: they would lie on the cards.
 * `still` is for a bar with nothing to do yet: it stays in its place and covers
 * nothing of the table.
 */
export function TableBar({
	atEnd = false,
	children,
	className,
	still = false,
}: {
	atEnd?: boolean;
	children: ReactNode;
	className?: string;
	still?: boolean;
}) {
	const corner = atEnd ? "end" : "";
	return (
		<div
			className={cn(
				still
					? null
					: "sticky bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-20 md:bottom-4",
				className
			)}
			data-bottom-bar={still ? undefined : corner}
			data-table-bar=""
			ref={still ? undefined : measureBottomBar}
		>
			<div className="space-y-2 rounded-2xl bg-popover p-2.5 shadow-lg">
				{children}
			</div>
		</div>
	);
}

/** Every button of the row makes way for another one once it did its work. */
const press = (act: () => void) => (event: MouseEvent<HTMLElement>) => {
	keepFocusNear(event);
	act();
};

/** What the row says about a slip that got no answer. */
export const HELD_WORDS = "No answer came. Press again, you never pay twice.";

/**
 * The row under the chips: what is on the slip, and what can be done with it.
 * Nothing is paid until the button `placeLabel`.
 */
export function SlipRow({
	busy,
	children,
	filled,
	held = false,
	locked,
	onClear,
	onPlace,
	onRepeat,
	onUndo,
	placeLabel,
	signedIn,
}: {
	busy: boolean;
	/** What the row says on the left. */
	children: ReactNode;
	/** Something is on the slip and not placed yet. */
	filled: boolean;
	/** The slip got no answer: it can be sent again or dropped, not changed. */
	held?: boolean;
	locked: boolean;
	onClear: () => void;
	onPlace: () => void;
	/** Null when there is no earlier bet to repeat. */
	onRepeat: (() => void) | null;
	onUndo: () => void;
	placeLabel: string;
	signedIn: boolean;
}) {
	return (
		<div className="flex min-h-10 items-center gap-2 pl-1.5">
			<p className="min-w-0 flex-1 text-muted-foreground text-sm" role="status">
				{children}
			</p>
			{filled ? (
				<>
					<Button
						aria-label="Undo"
						disabled={busy || held}
						onClick={press(onUndo)}
						size="icon-lg"
						title="Undo"
						variant="ghost"
					>
						<Undo2Icon />
					</Button>
					<Button
						aria-label="Clear"
						disabled={busy}
						onClick={press(onClear)}
						size="icon-lg"
						title="Clear"
						variant="ghost"
					>
						<EraserIcon />
					</Button>
				</>
			) : null}
			{signedIn && !filled && onRepeat ? (
				<Button
					className="h-10 px-4"
					disabled={locked}
					onClick={press(onRepeat)}
					size="lg"
					variant="secondary"
				>
					Same again
				</Button>
			) : null}
			{signedIn && filled ? (
				<Button
					busy={busy}
					className="h-10 px-4"
					disabled={locked}
					onClick={press(onPlace)}
					size="lg"
				>
					{placeLabel}
				</Button>
			) : null}
			{signedIn ? null : (
				<Button
					className="h-10 px-4"
					nativeButton={false}
					render={<Link href="/login" />}
					size="lg"
				>
					Sign in to play
				</Button>
			)}
		</div>
	);
}

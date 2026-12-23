"use client";

import { BottomSheet, SheetBody } from "@hype/ui/components/bottom-sheet";
import { Button } from "@hype/ui/components/button";
import { useIsMobile } from "@hype/ui/hooks/use-mobile";
import { cn } from "@hype/ui/lib/utils";
import type { LucideIcon } from "lucide-react";
import { type ReactNode, useState } from "react";

/*
 * The answer to one batch action (Break the Safe tries #1199, auto craft
 * #1223, lottery auto buy #1226): a summary card under the control on a
 * computer, a bottom sheet (half the screen at most) on a phone, with a "Last
 * result" button to open it again.
 */

/** A batch's answer, kept until the next batch, and whether its phone sheet is open. */
export interface BatchResultState<T> {
	clear: () => void;
	phone: boolean;
	result: T | null;
	setSheet: (open: boolean) => void;
	sheet: boolean;
	/** Keep a new answer; a phone opens its sheet. */
	show: (result: T) => void;
}

export function useBatchResult<T>(): BatchResultState<T> {
	const phone = useIsMobile();
	const [result, setResult] = useState<T | null>(null);
	const [sheet, setSheet] = useState(false);
	return {
		clear: () => setResult(null),
		phone,
		result,
		setSheet,
		sheet,
		show: (next) => {
			setResult(next);
			setSheet(phone);
		},
	};
}

/** "Last result": opens a phone's sheet again after it was closed. */
export function LastResultButton<T>({ state }: { state: BatchResultState<T> }) {
	if (!(state.phone && state.result) || state.sheet) {
		return null;
	}
	return (
		<Button onClick={() => state.setSheet(true)} type="button" variant="ghost">
			Last result
		</Button>
	);
}

/**
 * Where the answer shows: `children(result)` inline on a computer, in a
 * bottom sheet named `title` on a phone.
 */
export function BatchResultSheet<T>({
	children,
	state,
	title,
}: {
	children: (result: T) => ReactNode;
	state: BatchResultState<T>;
	title: string;
}) {
	const { result } = state;
	if (!state.phone) {
		return result ? children(result) : null;
	}
	return (
		<BottomSheet
			onOpenChange={state.setSheet}
			open={state.sheet && result !== null}
			title={title}
		>
			<SheetBody className="px-4 pt-1 pb-4">
				{result ? children(result) : null}
			</SheetBody>
		</BottomSheet>
	);
}

/**
 * The summary card of a batch: an icon and headline, one line of counts
 * (`stats`, joined with dots), why it stopped early (`note`) and the units
 * (`children`, a list that scrolls inside the card).
 */
export function BatchSummary({
	children,
	headline,
	icon: Icon,
	note,
	stats,
	success = false,
}: {
	children?: ReactNode;
	headline: ReactNode;
	icon: LucideIcon;
	note?: ReactNode;
	stats: readonly ReactNode[];
	/** The batch won or made something: green. */
	success?: boolean;
}) {
	return (
		<div
			aria-live="polite"
			className={cn(
				"space-y-2 rounded-lg p-3",
				success ? "bg-success/10" : "bg-muted/40"
			)}
			role="status"
		>
			<p className="flex items-start gap-2 font-medium text-sm">
				<Icon
					className={cn(
						"mt-0.5 size-4 shrink-0",
						success ? "text-success" : "text-muted-foreground"
					)}
				/>
				<span>{headline}</span>
			</p>
			<p className="text-muted-foreground text-xs tabular-nums">
				{stats.reduce<ReactNode>(
					(line, stat) =>
						line === null ? (
							stat
						) : (
							<>
								{line} · {stat}
							</>
						),
					null
				)}
			</p>
			{note ? <p className="text-sm">{note}</p> : null}
			{children}
		</div>
	);
}

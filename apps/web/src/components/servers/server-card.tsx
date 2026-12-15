"use client";

import { cn } from "@hype/ui/lib/utils";
import {
	CircleDotIcon,
	FlameIcon,
	LockIcon,
	PowerOffIcon,
	SproutIcon,
	UsersIcon,
} from "lucide-react";
import type { ComponentType } from "react";

import type { Row } from "./browser-model";
import { SeatMeter } from "./seat-meter";
import { type StatusKind, statusOf } from "./server-status";

const STATUS_ICON: Record<StatusKind, ComponentType<{ className?: string }>> = {
	almostFull: FlameIcon,
	down: PowerOffIcon,
	empty: CircleDotIcon,
	full: UsersIcon,
	live: CircleDotIcon,
	locked: LockIcon,
	seeding: SproutIcon,
};

/** The mode tag: a small fill in the mode's colour. */
export function ModeTag({ row, className }: { row: Row; className?: string }) {
	return (
		<span className={cn("mode-tag", className)} data-mode={row.mode.key}>
			{row.mode.label}
		</span>
	);
}

/** The status word with its mark, on the Play card. */
export function StatusTag({
	row,
	className,
}: {
	row: Row;
	className?: string;
}) {
	const status = statusOf(row);
	const Icon = STATUS_ICON[status.kind];
	return (
		<span className={cn("status-tag", className)} data-status={status.kind}>
			<Icon aria-hidden="true" className="size-3" />
			{status.label}
		</span>
	);
}

/** "12 of 24" with the seat meter in the mode's colour. */
export function SeatCount({
	row,
	className,
}: {
	row: Row;
	className?: string;
}) {
	return (
		<span className={cn("flex items-center gap-2", className)}>
			<SeatMeter className="flex-1" row={row} tone="mode" />
			<span className="shrink-0 text-xs tabular-nums">
				<span className="font-semibold">{row.humans}</span>
				<span className="opacity-75"> of {row.slots}</span>
			</span>
		</span>
	);
}

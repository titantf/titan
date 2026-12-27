"use client";

// Putting a list in order (#1303): a grip to drag or to move with the arrow
// keys, and buttons that do the same for anyone who does neither.

import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import {
	ArrowDownIcon,
	ArrowLeftIcon,
	ArrowRightIcon,
	ArrowUpIcon,
	CopyIcon,
	CopyPlusIcon,
	GripVerticalIcon,
	type LucideIcon,
	ScissorsIcon,
	Trash2Icon,
} from "lucide-react";
import type { KeyboardEvent, PointerEvent } from "react";
import { Tip } from "@/components/mvm/options/tip";
import { keyPlace } from "@/lib/mvm/reorder";
import { usePieceKind, usePieceTools } from "./piece";
import { TOUCH_ICON } from "./touch";

export function Grip({
	at,
	count,
	label,
	onMove,
	onPointerDown,
}: {
	at: number;
	count: number;
	label: string;
	onMove: (to: number) => void;
	onPointerDown: (event: PointerEvent<HTMLElement>) => void;
}) {
	const kind = usePieceKind();
	const onKeyDown = (event: KeyboardEvent) => {
		const to = keyPlace(event.key, at, count);
		if (to !== null) {
			event.preventDefault();
			event.stopPropagation();
			onMove(to);
		}
	};
	return (
		<Button
			aria-description={
				kind === "spawn"
					? "Shift with left or right moves it to the next wave."
					: undefined
			}
			aria-label={`Move ${label}: drag, or use the arrow keys`}
			className={`cursor-grab touch-none active:cursor-grabbing ${TOUCH_ICON}`}
			data-grip=""
			onKeyDown={onKeyDown}
			onPointerDown={onPointerDown}
			size="icon-sm"
			variant="ghost"
		>
			<GripVerticalIcon />
		</Button>
	);
}

function Action({
	disabled,
	icon: Icon,
	label,
	onClick,
	tip,
}: {
	disabled?: boolean;
	icon: LucideIcon;
	label: string;
	onClick: () => void;
	tip: string;
}) {
	return (
		<Tip text={tip}>
			<Button
				aria-label={label}
				className={TOUCH_ICON}
				disabled={disabled}
				onClick={onClick}
				size="icon-sm"
				variant="ghost"
			>
				<Icon />
			</Button>
		</Tip>
	);
}

/** Move, copy, cut, duplicate and delete for one item of a list. */
export function ListActions({
	axis = "column",
	className,
	count,
	index,
	label,
	onDuplicate,
	onMove,
	onRemove,
}: {
	/** The way the list runs: a wave strip is a row. */
	axis?: "column" | "row";
	className?: string;
	count: number;
	index: number;
	label: string;
	onDuplicate: () => void;
	onMove: (to: number) => void;
	onRemove: () => void;
}) {
	const tools = usePieceTools();
	const row = axis === "row";
	const [back, on] = row ? ["left", "right"] : ["up", "down"];
	return (
		<div
			className={cn(
				"flex shrink-0 flex-wrap items-center justify-end gap-0.5 sm:pointer-coarse:max-w-34",
				className
			)}
		>
			<Action
				disabled={index === 0}
				icon={row ? ArrowLeftIcon : ArrowUpIcon}
				label={`Move ${label} ${back}`}
				onClick={() => onMove(index - 1)}
				tip={`Move ${back}`}
			/>
			<Action
				disabled={index === count - 1}
				icon={row ? ArrowRightIcon : ArrowDownIcon}
				label={`Move ${label} ${on}`}
				onClick={() => onMove(index + 1)}
				tip={`Move ${on}`}
			/>
			<Action
				icon={CopyPlusIcon}
				label={`Duplicate ${label}`}
				onClick={onDuplicate}
				tip="Duplicate (Ctrl+D)"
			/>
			{tools ? (
				<>
					<Action
						icon={CopyIcon}
						label={`Copy ${label}`}
						onClick={tools.copy}
						tip="Copy (Ctrl+C)"
					/>
					<Action
						icon={ScissorsIcon}
						label={`Cut ${label}`}
						onClick={tools.cut}
						tip="Cut (Ctrl+X)"
					/>
				</>
			) : null}
			<Action
				icon={Trash2Icon}
				label={`Delete ${label}`}
				onClick={onRemove}
				tip="Delete (Del)"
			/>
		</div>
	);
}

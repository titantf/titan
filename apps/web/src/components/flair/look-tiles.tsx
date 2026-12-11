"use client";

import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "@hype/ui/components/tooltip";
import { cn } from "@hype/ui/lib/utils";
import { LockIcon } from "lucide-react";
import type { ReactNode } from "react";

import { itemFrame } from "@/components/items/item-image";

// The loadout's slot and choice tiles, shared by the profile look and the
// name card (components/name-tags).

/** The tile frame of a filled slot, in the item's quality colour. */
const FILLED =
	"item-frame relative flex size-20 items-center justify-center overflow-hidden p-1.5";
const EMPTY =
	"relative flex size-20 items-center justify-center rounded-[13px] border-2 border-border border-dashed p-1.5 hover:bg-muted";

/** A loadout-style slot: picture in a frame, its label under it. */
export function SlotTile({
	label,
	ariaLabel,
	quality,
	children,
	onClick,
	tip,
}: {
	label: string;
	ariaLabel: string;
	/** Quality of the worn item; none for an empty slot. */
	quality?: string;
	children: ReactNode;
	onClick: () => void;
	tip?: ReactNode;
}) {
	return (
		<div className="flex w-20 flex-col items-center gap-1">
			<Tooltip>
				<TooltipTrigger
					render={
						<button
							aria-label={ariaLabel}
							className={quality ? FILLED : EMPTY}
							onClick={onClick}
							type="button"
							{...(quality ? itemFrame(quality) : {})}
						/>
					}
				>
					{children}
				</TooltipTrigger>
				<TooltipContent className="max-w-64">
					<p className="font-medium">{ariaLabel}</p>
					{tip ? (
						<p className="text-muted-foreground mt-1 text-xs">{tip}</p>
					) : null}
				</TooltipContent>
			</Tooltip>
			<span className="text-muted-foreground line-clamp-2 w-full text-center text-[11px] leading-tight">
				{label}
			</span>
		</div>
	);
}

/** One choice in the picker: a framed picture with its name under it. */
export function ChoiceTile({
	name,
	quality,
	locked,
	lockText,
	note,
	selected,
	disabled,
	children,
	onClick,
	onTry,
}: {
	name: string;
	quality?: string;
	locked?: boolean;
	lockText?: string;
	/** A short line under the name (where the item is worn, what it is for). */
	note?: string;
	selected?: boolean;
	disabled?: boolean;
	children: ReactNode;
	onClick: () => void;
	onTry?: (on: boolean) => void;
}) {
	const tryProps = onTry
		? {
				onBlur: () => onTry(false),
				onFocus: () => onTry(true),
				onPointerEnter: () => onTry(true),
				onPointerLeave: () => onTry(false),
			}
		: {};
	const sub = locked && lockText ? lockText : note;
	return (
		<div className="flex w-20 flex-col items-center gap-1">
			<button
				aria-disabled={locked ? "true" : undefined}
				aria-label={locked ? `${name}, locked. ${lockText ?? ""}` : name}
				aria-pressed={locked ? undefined : selected}
				className={cn(
					quality ? FILLED : EMPTY,
					"disabled:cursor-not-allowed",
					locked && "opacity-55 saturate-50",
					selected &&
						"ring-foreground ring-offset-background ring-2 ring-offset-2"
				)}
				disabled={disabled}
				onClick={onClick}
				type="button"
				{...(quality ? itemFrame(quality) : {})}
				{...tryProps}
			>
				{children}
				{locked ? (
					<span className="bg-background/90 absolute top-1 right-1 grid size-4 place-items-center rounded-full">
						<LockIcon aria-hidden className="size-2.5" />
					</span>
				) : null}
			</button>
			<span className="line-clamp-2 w-full text-center text-[11px] leading-tight font-medium">
				{name}
			</span>
			{sub ? (
				<span className="text-muted-foreground -mt-1 w-full truncate text-center text-[10px]">
					{sub}
				</span>
			) : null}
		</div>
	);
}

"use client";

// One row of the Customise list (place-list.tsx): the grip, the icon and name,
// the menu with its moves, the arrow of a main item and the eye.
import { cn } from "@hype/ui/lib/utils";
import {
	ChevronRightIcon,
	EllipsisIcon,
	EyeIcon,
	EyeOffIcon,
	GripVerticalIcon,
	LockIcon,
} from "lucide-react";
import {
	type ComponentType,
	type KeyboardEvent,
	lazy,
	type ReactNode,
	type PointerEvent as ReactPointerEvent,
} from "react";

import { LazyMenu } from "@/components/core/lazy-menu";

import type { PlaceMoves } from "./place-menu";
import type { PlaceSlot } from "./place-slots";

const loadMenu = () => import("./place-menu");
const PlaceMenu = lazy(loadMenu);

export interface PlaceItem {
	/** The place it holds its subitems in, also without any. */
	group?: string;
	icon?: ComponentType<{ className?: string }>;
	title: string;
}

const ICON_BUTTON =
	"grid shrink-0 place-items-center rounded-full text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring";

interface RowProps {
	/** The subitems of an open main item, under its row. */
	children?: ReactNode;
	/** How far it is dragged. */
	drag: { dx: number; dy: number } | null;
	expanded: boolean;
	here: boolean;
	hidden: boolean;
	id: string;
	/** The dragged row lands under this shut main item. */
	into: boolean;
	item: PlaceItem;
	level: 0 | 1;
	locked: boolean;
	moves: () => PlaceMoves;
	/** Null without subitems. */
	onExpand: ((open: boolean) => void) | null;
	onGrab: (event: ReactPointerEvent<HTMLElement>) => void;
	onHide: () => void;
	onLand: (slot: PlaceSlot) => void;
	onLevel: (by: -1 | 1) => void;
	onStep: (by: -1 | 1) => void;
	roomy: boolean;
}

function Grip({
	box,
	hint,
	locked,
	onKeyDown,
}: {
	box: string;
	hint: string;
	locked: boolean;
	onKeyDown: (event: KeyboardEvent) => void;
}) {
	return (
		<button
			aria-label={hint}
			aria-roledescription="sortable"
			className={cn(
				ICON_BUTTON,
				"cursor-grab touch-none active:cursor-grabbing group-hover/row:text-foreground",
				box
			)}
			data-grip=""
			onKeyDown={onKeyDown}
			type="button"
		>
			<GripVerticalIcon
				aria-hidden="true"
				className={cn(
					"size-4",
					locked && "hidden group-focus-within/row:block group-hover/row:block"
				)}
			/>
			{locked ? (
				<LockIcon
					aria-hidden="true"
					className="size-4 group-focus-within/row:hidden group-hover/row:hidden"
				/>
			) : null}
		</button>
	);
}

function ExpandButton({
	box,
	expanded,
	onClick,
	title,
}: {
	box: string;
	expanded: boolean;
	onClick: () => void;
	title: string;
}) {
	return (
		<button
			aria-expanded={expanded}
			aria-label={`Pages in ${title}`}
			className={cn(ICON_BUTTON, box)}
			onClick={onClick}
			type="button"
		>
			<ChevronRightIcon
				aria-hidden="true"
				className={cn(
					"size-4 transition-transform motion-reduce:transition-none",
					expanded && "rotate-90"
				)}
			/>
		</button>
	);
}

/** The row's moves without dragging (place-menu.tsx). */
function MoreButton({
	box,
	moves,
	onLand,
	roomy,
	title,
}: Pick<RowProps, "moves" | "onLand" | "roomy"> & {
	box: string;
	title: string;
}) {
	const trigger = (
		<button
			aria-label={`Move ${title} to…`}
			className={cn(
				ICON_BUTTON,
				box,
				// With a mouse it comes up on the row, so a long name keeps its room.
				!roomy &&
					"pointer-coarse:grid hidden group-focus-within/row:grid group-hover/row:grid aria-expanded:grid"
			)}
			type="button"
		>
			<EllipsisIcon aria-hidden="true" className="size-4" />
		</button>
	);
	return (
		<LazyMenu
			popup={
				<PlaceMenu
					moves={moves()}
					onMove={onLand}
					title={`Move ${title}`}
					trigger={trigger}
				/>
			}
			preload={loadMenu}
			trigger={trigger}
		/>
	);
}

function EyeButton({
	box,
	hidden,
	onClick,
	title,
}: {
	box: string;
	hidden: boolean;
	onClick: () => void;
	title: string;
}) {
	const Icon = hidden ? EyeOffIcon : EyeIcon;
	return (
		<button
			aria-label={`${hidden ? "Show" : "Hide"} ${title}`}
			className={cn(ICON_BUTTON, box)}
			onClick={onClick}
			type="button"
		>
			<Icon aria-hidden="true" className="size-4" />
		</button>
	);
}

export function PlaceRow({
	children,
	drag,
	expanded,
	here,
	hidden,
	id,
	into,
	item,
	level,
	locked,
	moves,
	onExpand,
	onGrab,
	onHide,
	onLand,
	onLevel,
	onStep,
	roomy,
}: RowProps) {
	const { icon: Icon, title } = item;
	const box = roomy ? "size-10" : "size-8";
	const onKeyDown = (event: KeyboardEvent) => {
		if (event.key === "ArrowUp" || event.key === "ArrowDown") {
			event.preventDefault();
			onStep(event.key === "ArrowUp" ? -1 : 1);
		} else if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
			event.preventDefault();
			onLevel(event.key === "ArrowRight" ? 1 : -1);
		}
	};
	const dragged = drag !== null;
	return (
		<li
			className={cn(
				"relative",
				dragged && "z-10 rounded-[1.375rem] bg-muted shadow-lg"
			)}
			style={
				dragged
					? {
							transform: `translate(${drag.dx}px, ${drag.dy}px) rotate(-1deg)`,
						}
					: undefined
			}
		>
			<div
				className={cn(
					"group/row relative flex select-none items-center rounded-full font-semibold",
					roomy ? "h-11 text-base" : "h-9 text-[15px]",
					level === 1 &&
						(roomy
							? "pl-5 font-medium text-[15px]"
							: "pl-4 font-medium text-sm"),
					into && "bg-brand/15",
					!(dragged || into) && "hover:bg-foreground/[0.05]"
				)}
				data-row={id}
				onPointerDown={onGrab}
			>
				<Grip
					box={box}
					hint={`Move ${title}${locked && !here ? " (always shown)" : ""}`}
					locked={locked}
					onKeyDown={onKeyDown}
				/>
				{Icon ? (
					<Icon
						aria-hidden="true"
						className={cn("mr-2 size-[18px] shrink-0", hidden && "opacity-50")}
					/>
				) : null}
				<span
					className={cn(
						"min-w-0 flex-1 truncate pl-1",
						hidden && "text-muted-foreground"
					)}
				>
					{title}
				</span>
				{here ? (
					<span className="shrink-0 pr-3 pl-2 font-normal text-muted-foreground text-xs">
						this page
					</span>
				) : null}
				<MoreButton
					box={box}
					moves={moves}
					onLand={onLand}
					roomy={roomy}
					title={title}
				/>
				{onExpand ? (
					<ExpandButton
						box={box}
						expanded={expanded}
						onClick={() => onExpand(!expanded)}
						title={title}
					/>
				) : null}
				{locked ? null : (
					<EyeButton box={box} hidden={hidden} onClick={onHide} title={title} />
				)}
			</div>
			{children}
		</li>
	);
}

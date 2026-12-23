"use client";

// The list of the Customise mode (#849), drawn by titan.tf's sidebar and phone
// sheet and by the launcher's sidebar: every item of the sidebar and of the
// account menu in the player's order, hidden ones dimmed in place. An item
// goes anywhere: up, down, into the other menu, in or out of a submenu.
import type { ArrangedSection } from "@hype/contracts/nav-layout-merge";
import { cn } from "@hype/ui/lib/utils";
import {
	ChevronRightIcon,
	EyeIcon,
	EyeOffIcon,
	GripVerticalIcon,
	LockIcon,
} from "lucide-react";
import {
	type ComponentType,
	type KeyboardEvent,
	type ReactNode,
	type PointerEvent as ReactPointerEvent,
	useEffect,
	useRef,
	useState,
} from "react";

import {
	type Fits,
	type PlaceHeading,
	type PlaceSlot,
	placeRows,
	slotNow,
	slotsFor,
} from "./place-slots";
import { usePlaceDrag } from "./use-place-drag";

export interface PlaceItem {
	/** The submenu this item stands for. */
	group?: string;
	icon?: ComponentType<{ className?: string }>;
	title: string;
}

export interface PlaceListProps {
	fits: Fits;
	/** The menus, top to bottom. */
	headings: readonly PlaceHeading[];
	/** The open page's item: it moves, but always shows. */
	here?: string | null;
	itemOf: (id: string) => PlaceItem | undefined;
	/** Items that always show. */
	locked: ReadonlySet<string>;
	onHide: (id: string, hidden: boolean) => void;
	onMove: (id: string, to: { after: string | null; place: string }) => void;
	places: Readonly<Record<string, ArrangedSection>>;
	/** Thumb-high rows, on a phone. */
	roomy?: boolean;
}

const ICON_BUTTON =
	"grid shrink-0 place-items-center rounded-full text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring";

interface RowProps {
	/** The pages of an open submenu, under its row. */
	children?: ReactNode;
	dy: number | null;
	expanded: boolean;
	here: boolean;
	hidden: boolean;
	id: string;
	/** A page is held over this shut submenu. */
	into: boolean;
	item: PlaceItem;
	level: 0 | 1;
	locked: boolean;
	onExpand: (open: boolean) => void;
	onGrab: (event: ReactPointerEvent<HTMLElement>) => void;
	onHide: () => void;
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
			// In the phone's sheet a finger here moves the row, not the sheet.
			data-sheet-nodrag=""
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

function Row({
	children,
	dy,
	expanded,
	here,
	hidden,
	id,
	into,
	item,
	level,
	locked,
	onExpand,
	onGrab,
	onHide,
	onStep,
	roomy,
}: RowProps) {
	const { group, icon: Icon, title } = item;
	const box = roomy ? "size-11" : "size-9";
	const onKeyDown = (event: KeyboardEvent) => {
		if (event.key === "ArrowUp" || event.key === "ArrowDown") {
			event.preventDefault();
			onStep(event.key === "ArrowUp" ? -1 : 1);
		} else if (
			group &&
			(event.key === "ArrowRight" || event.key === "ArrowLeft")
		) {
			event.preventDefault();
			onExpand(event.key === "ArrowRight");
		}
	};
	const dragged = dy !== null;
	return (
		<li
			className={cn(
				"relative",
				dragged && "z-10 rounded-[1.375rem] bg-muted shadow-lg"
			)}
			style={
				dragged ? { transform: `translateY(${dy}px) rotate(-1deg)` } : undefined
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
						hidden && "text-muted-foreground/70"
					)}
				>
					{title}
				</span>
				{here ? (
					<span className="shrink-0 pr-3 pl-2 font-normal text-muted-foreground text-xs">
						this page
					</span>
				) : null}
				{group ? (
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

/**
 * A row is dragged, or moved with the arrow keys on its grip: up and down
 * through every spot, right and left to open and shut a submenu. Every change
 * goes straight to `onMove` and `onHide`.
 */
export function PlaceList({
	fits,
	headings,
	here = null,
	itemOf,
	locked,
	onHide,
	onMove,
	places,
	roomy = false,
}: PlaceListProps) {
	const list = useRef<HTMLDivElement>(null);
	const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
	/** Read out after a change: the list moves in silence otherwise. */
	const [said, setSaid] = useState("");
	const itemsIn = (place: string) => places[place]?.all ?? [];
	const rows = placeRows(headings, itemsIn, (id) => itemOf(id)?.group, open);
	const titleOf = (id: string) => itemOf(id)?.title ?? "";

	// A row that changes menus is a new element, so its grip has to take the
	// focus again.
	const refocus = useRef<string | null>(null);
	useEffect(() => {
		const id = refocus.current;
		if (id === null) {
			return;
		}
		refocus.current = null;
		const grip = [
			...(list.current?.querySelectorAll<HTMLElement>("[data-row]") ?? []),
		]
			.find((row) => row.dataset.row === id)
			?.querySelector<HTMLElement>("[data-grip]");
		if (grip && grip !== document.activeElement) {
			grip.focus();
		}
	});

	const expand = (id: string, on: boolean) => {
		const next = new Set(open);
		if (on) {
			next.add(id);
		} else {
			next.delete(id);
		}
		setOpen(next);
	};
	const nameOf = (place: string) =>
		headings.find((heading) => heading.id === place)?.title ??
		titleOf(
			rows.find((row) => row.kind === "item" && row.group === place)?.id ?? ""
		);

	const land = (id: string, slot: PlaceSlot) => {
		const from = rows.find((row) => row.kind === "item" && row.id === id);
		const rest = itemsIn(slot.place).filter((other) => other !== id);
		const at = slot.after === null ? 0 : rest.indexOf(slot.after) + 1;
		refocus.current = id;
		if (slot.into) {
			// Open it, so the page is seen where it went.
			expand(slot.into, true);
		}
		onMove(id, { after: slot.after, place: slot.place });
		const where =
			from?.place === slot.place ? "" : `, in ${nameOf(slot.place)}`;
		setSaid(`${titleOf(id)}, ${at + 1} of ${rest.length + 1}${where}`);
	};
	const { drag, start } = usePlaceDrag(list, rows, fits, land);

	const step = (id: string, by: -1 | 1) => {
		const slots = slotsFor(rows, id, fits);
		const slot = slots[slotNow(rows, id, slots) + by];
		if (slot) {
			land(id, slot);
		}
	};

	const rowsIn = (place: string, level: 0 | 1): ReactNode =>
		itemsIn(place).map((id) => {
			const item = itemOf(id);
			if (!item) {
				return null;
			}
			const hidden = places[place]?.hidden.includes(id) ?? false;
			const expanded = Boolean(item.group) && open.has(id);
			return (
				<Row
					dy={drag?.id === id ? drag.dy : null}
					expanded={expanded}
					here={here === id}
					hidden={hidden}
					id={id}
					into={drag?.landing?.slot.into === id}
					item={item}
					key={id}
					level={level}
					locked={locked.has(id)}
					onExpand={(on) => expand(id, on)}
					onGrab={start(id)}
					onHide={() => {
						onHide(id, !hidden);
						setSaid(`${item.title} ${hidden ? "shown" : "hidden"}`);
					}}
					onStep={(by) => step(id, by)}
					roomy={roomy}
				>
					{item.group && expanded ? (
						<ul aria-label={item.title}>
							{rowsIn(item.group, 1)}
							{itemsIn(item.group).length === 0 ? (
								<li className="py-1.5 pl-14 text-muted-foreground text-sm">
									Drag a page here
								</li>
							) : null}
						</ul>
					) : null}
				</Row>
			);
		});

	const line = drag?.landing?.line ?? null;
	return (
		<>
			<div className="relative" ref={list}>
				{headings.map(({ id, title }, index) => (
					<section aria-label={title} key={id}>
						<p
							className={cn(
								"px-3 pb-1 font-semibold text-muted-foreground text-xs",
								index > 0 && "pt-4"
							)}
							data-heading={id}
						>
							{title}
						</p>
						<ul>{rowsIn(id, 0)}</ul>
					</section>
				))}
				{line === null ? null : (
					<div
						aria-hidden="true"
						className={cn(
							"pointer-events-none absolute right-2 z-20 h-0.5 -translate-y-1/2 rounded-full bg-brand",
							drag?.landing?.slot.level === 1 ? "left-8" : "left-2"
						)}
						data-part="landing"
						style={{ top: line }}
					/>
				)}
			</div>
			<p className="sr-only" role="status">
				{said}
			</p>
		</>
	);
}

/**
 * Customise mode of the sidebar (issue #569): drag a row by its grip (or
 * focus the grip and use the arrow keys) to reorder, the eye hides or shows
 * it, Reset goes back to the default. Every change is saved at once. Settings
 * and the open page have a padlock: they move, but can't be hidden.
 */
import { Button } from "@hype/ui/components/button";
import { cn } from "cn";
import {
	CheckIcon,
	EyeIcon,
	EyeOffIcon,
	GripVerticalIcon,
	LockIcon,
} from "lucide-react";
import type { KeyboardEvent, PointerEvent } from "react";
import { useEffect, useRef, useState } from "react";

import type { NavItemView } from "../lib/nav-layout";
import {
	dropIndex,
	isDefaultLayout,
	moveTo,
	sectionItems,
	setHidden,
} from "../lib/nav-layout";
import {
	resetNavLayout,
	saveNavLayout,
	setCustomising,
	sidebarDefaults,
	useNavLayout,
} from "../lib/nav-layout-store";
import type { NavItem } from "./sidebar-nav";

/** Half the 4 px gap between rows: the landing line sits in its middle. */
const HALF_GAP = 2;

interface Drag {
	/** How far the row has been dragged, in px. */
	dy: number;
	id: string;
	/** The landing line's height in the list; null where the row already is. */
	line: number | null;
}

function Row({
	current,
	drag,
	item,
	nav,
	onDragStart,
	onKeyMove,
	onToggle,
}: {
	current: boolean;
	drag: Drag | null;
	item: NavItemView;
	nav: NavItem;
	onDragStart: (event: PointerEvent<HTMLButtonElement>) => void;
	onKeyMove: (delta: -1 | 1) => void;
	onToggle: () => void;
}) {
	const onKeyDown = (event: KeyboardEvent) => {
		if (event.key === "ArrowUp" || event.key === "ArrowDown") {
			event.preventDefault();
			onKeyMove(event.key === "ArrowUp" ? -1 : 1);
		}
	};
	return (
		<li
			className={cn(
				"group/row relative flex h-10 shrink-0 items-center rounded-full pr-1 text-[15px]",
				current && "bg-foreground/[0.06] font-semibold",
				drag && "z-10 bg-popover shadow-lg"
			)}
			data-nav-row={item.id}
			style={
				drag
					? { transform: `translateY(${drag.dy}px) rotate(-1.5deg)` }
					: undefined
			}
		>
			<button
				aria-label={
					item.locked ? `Move ${nav.label} (always shown)` : `Move ${nav.label}`
				}
				aria-roledescription="sortable"
				className="flex h-9 w-8 shrink-0 cursor-grab touch-none items-center justify-center rounded-full text-muted-foreground active:cursor-grabbing group-hover/row:text-foreground"
				data-nav-grip={item.id}
				onKeyDown={onKeyDown}
				onPointerDown={onDragStart}
				type="button"
			>
				<GripVerticalIcon
					className={cn(
						"size-4",
						item.locked &&
							"hidden group-focus-within/row:block group-hover/row:block"
					)}
				/>
				{item.locked ? (
					<LockIcon className="size-3.5 group-focus-within/row:hidden group-hover/row:hidden" />
				) : null}
			</button>
			<nav.icon
				className={cn("size-[18px] shrink-0", item.hidden && "opacity-50")}
			/>
			<span
				className={cn(
					"ml-3 min-w-0 flex-1 truncate",
					item.hidden && "text-muted-foreground"
				)}
			>
				{nav.label}
			</span>
			{item.locked ? null : (
				<Button
					aria-label={item.hidden ? `Show ${nav.label}` : `Hide ${nav.label}`}
					className="shrink-0 rounded-full text-muted-foreground hover:text-foreground"
					onClick={onToggle}
					size="icon-sm"
					variant="ghost"
				>
					{item.hidden ? <EyeOffIcon /> : <EyeIcon />}
				</Button>
			)}
		</li>
	);
}

export function SidebarCustomise({
	current,
	items,
}: {
	current: string;
	items: readonly NavItem[];
}) {
	const layout = useNavLayout();
	const defaults = sidebarDefaults(items.map((item) => item.id));
	const byId = new Map(items.map((item) => [item.id, item]));
	const all = sectionItems(defaults, layout, current);
	const order = all.map((item) => item.id);
	const listRef = useRef<HTMLUListElement>(null);
	const [drag, setDrag] = useState<Drag | null>(null);
	/** Read out after a move or a hide: the list changes in silence otherwise. */
	const [said, setSaid] = useState("");

	// Focus moves into the list (the menu or button that opened this is gone
	// or behind the dimmed page), and Esc is Done.
	useEffect(() => {
		listRef.current
			?.querySelector<HTMLElement>("[data-nav-grip]")
			?.focus({ preventScroll: true });
		const onKey = (event: globalThis.KeyboardEvent) => {
			if (event.key === "Escape" && !event.defaultPrevented) {
				setCustomising(false);
			}
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, []);

	const move = (id: string, to: number) => {
		if (to < 0 || to >= order.length || to === order.indexOf(id)) {
			return;
		}
		saveNavLayout(moveTo(layout, defaults, id, to));
		setSaid(`${byId.get(id)?.label}, ${to + 1} of ${order.length}`);
	};

	const onDragStart =
		(id: string) => (event: PointerEvent<HTMLButtonElement>) => {
			const list = listRef.current;
			if (event.button !== 0 || !list) {
				return;
			}
			event.preventDefault();
			const grip = event.currentTarget;
			grip.setPointerCapture(event.pointerId);
			grip.focus({ preventScroll: true });
			const { top } = list.getBoundingClientRect();
			const rows = [
				...list.querySelectorAll<HTMLElement>("[data-nav-row]"),
			].map((row) => {
				const rect = row.getBoundingClientRect();
				return { bottom: rect.bottom - top, top: rect.top - top };
			});
			const middle = (row: { bottom: number; top: number }) =>
				(row.top + row.bottom) / 2;
			const from = order.indexOf(id);
			const own = rows[from];
			if (!own) {
				return;
			}
			const others = rows.filter((_, i) => i !== from).map(middle);
			const startY = event.clientY;
			let to = from;
			const onMove = (e: globalThis.PointerEvent) => {
				const dy = e.clientY - startY;
				to = dropIndex(others, middle(own) + dy);
				const landing = rows[to];
				let line: number | null = null;
				if (landing && to < from) {
					line = landing.top - HALF_GAP;
				} else if (landing && to > from) {
					line = landing.bottom + HALF_GAP;
				}
				setDrag({ dy, id, line });
			};
			const listening = new AbortController();
			const options = { signal: listening.signal };
			const stop = () => {
				listening.abort();
				setDrag(null);
			};
			grip.addEventListener("pointermove", onMove, options);
			grip.addEventListener("pointercancel", stop, options);
			grip.addEventListener(
				"pointerup",
				() => {
					stop();
					move(id, to);
				},
				options
			);
		};

	return (
		<section
			aria-labelledby="customise-sidebar"
			className="flex min-h-0 flex-1 flex-col overflow-y-auto overflow-x-hidden px-3"
		>
			<ul className="relative flex shrink-0 flex-col gap-1" ref={listRef}>
				{all.map((item) => {
					const nav = byId.get(item.id);
					return nav ? (
						<Row
							current={item.id === current}
							drag={drag?.id === item.id ? drag : null}
							item={item}
							key={item.id}
							nav={nav}
							onDragStart={onDragStart(item.id)}
							onKeyMove={(delta) =>
								move(item.id, order.indexOf(item.id) + delta)
							}
							onToggle={() => {
								saveNavLayout(
									setHidden(layout, defaults, item.id, !item.hidden, current)
								);
								setSaid(`${nav.label} ${item.hidden ? "shown" : "hidden"}`);
							}}
						/>
					) : null;
				})}
				{drag && drag.line !== null ? (
					<li
						aria-hidden="true"
						className="pointer-events-none absolute inset-x-2 z-20 h-0.5 -translate-y-1/2 rounded-full bg-brand"
						data-part="landing"
						style={{ top: drag.line }}
					/>
				) : null}
			</ul>
			<div className="mt-3 shrink-0 space-y-2.5 rounded-2xl bg-card p-3">
				<div>
					<h2 className="font-semibold text-sm" id="customise-sidebar">
						Customise sidebar
					</h2>
					<p className="mt-1 text-muted-foreground text-xs leading-snug">
						Drag to reorder. Click the eye to hide. Saved as you go.
					</p>
				</div>
				<div className="flex items-center gap-2">
					<Button
						className="rounded-full px-3.5"
						disabled={isDefaultLayout(layout, [defaults])}
						onClick={() => {
							resetNavLayout();
							setSaid("Back to the default order");
						}}
						size="sm"
						variant="secondary"
					>
						Reset
					</Button>
					<Button
						className="rounded-full bg-brand px-3.5 text-brand-foreground hover:bg-brand/90"
						onClick={() => setCustomising(false)}
						size="sm"
					>
						<CheckIcon data-icon="inline-start" />
						Done
					</Button>
				</div>
			</div>
			<p className="sr-only" role="status">
				{said}
			</p>
		</section>
	);
}

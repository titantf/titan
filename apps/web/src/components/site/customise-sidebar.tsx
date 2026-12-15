"use client";

import {
	isDefaultLayout,
	moveItem,
	setHidden,
} from "@hype/contracts/nav-layout-merge";
import { BottomSheet, SheetBody } from "@hype/ui/components/bottom-sheet";
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import {
	CheckIcon,
	EyeIcon,
	EyeOffIcon,
	GripVerticalIcon,
	LockIcon,
} from "lucide-react";
import { usePathname } from "next/navigation";
import {
	type KeyboardEvent,
	type PointerEvent,
	useEffect,
	useRef,
	useState,
} from "react";

import { closeCustomise, useEditNav, useNav } from "@/hooks/use-nav-layout";
import { PRIMARY_NAV_IDS, usePrimaryNav } from "@/hooks/use-primary-nav";
import { type RowDrag, useRowDrag } from "@/hooks/use-row-drag";
import { emptyLayout, NAV_SECTION } from "@/lib/nav-layout";

const HELP = "Drag to reorder. Use the eye to hide what you do not need.";

function Row({
	drag,
	hidden,
	id,
	locked,
	onGrab,
	onStep,
	onToggle,
	roomy,
	title,
}: {
	drag: RowDrag | null;
	hidden: boolean;
	id: string;
	/** The open page: it moves, but always shows. */
	locked: boolean;
	onGrab: (event: PointerEvent<HTMLElement>) => void;
	onStep: (by: -1 | 1) => void;
	onToggle: () => void;
	/** A thumb-high row, on a phone. */
	roomy: boolean;
	title: string;
}) {
	const onKeyDown = (event: KeyboardEvent) => {
		if (event.key === "ArrowUp" || event.key === "ArrowDown") {
			event.preventDefault();
			onStep(event.key === "ArrowUp" ? -1 : 1);
		}
	};
	const box = roomy ? "size-11" : "size-9";
	return (
		<li
			className={cn(
				"group/row relative flex items-center rounded-full font-semibold",
				roomy ? "h-11 text-base" : "h-9 text-[15px]",
				drag ? "z-10 bg-muted shadow-lg" : "hover:bg-foreground/[0.05]"
			)}
			data-row={id}
			style={
				drag
					? { transform: `translateY(${drag.dy}px) rotate(-1deg)` }
					: undefined
			}
		>
			<button
				aria-label={`Move ${title}`}
				aria-roledescription="sortable"
				className={cn(
					"grid shrink-0 cursor-grab touch-none place-items-center rounded-full text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing group-hover/row:text-foreground",
					box
				)}
				// In the phone's sheet a finger here moves the row, not the sheet.
				data-sheet-nodrag=""
				onKeyDown={onKeyDown}
				onPointerDown={onGrab}
				type="button"
			>
				<GripVerticalIcon
					aria-hidden="true"
					className={cn(
						"size-4",
						locked &&
							"hidden group-focus-within/row:block group-hover/row:block"
					)}
				/>
				{locked ? (
					<LockIcon
						aria-hidden="true"
						className="size-4 group-focus-within/row:hidden group-hover/row:hidden"
					/>
				) : null}
			</button>
			<span
				className={cn(
					"min-w-0 flex-1 truncate pl-1",
					hidden && "text-muted-foreground/70"
				)}
			>
				{title}
			</span>
			{locked ? (
				<span className="shrink-0 pr-3 pl-2 font-normal text-muted-foreground text-xs">
					this page
				</span>
			) : (
				<button
					aria-label={`${hidden ? "Show" : "Hide"} ${title}`}
					className={cn(
						"grid shrink-0 place-items-center rounded-full text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
						box
					)}
					onClick={onToggle}
					type="button"
				>
					{hidden ? (
						<EyeOffIcon aria-hidden="true" className="size-4" />
					) : (
						<EyeIcon aria-hidden="true" className="size-4" />
					)}
				</button>
			)}
		</li>
	);
}

/**
 * Every first-level row in the player's order, hidden ones dimmed in place.
 * A row is dragged by its grip, or moved with the arrow keys on it. Every
 * change is saved at once.
 */
function CustomiseList({ roomy = false }: { roomy?: boolean }) {
	const nav = usePrimaryNav();
	const edit = useEditNav();
	const list = useRef<HTMLUListElement>(null);
	/** Read out after a change: the list moves in silence otherwise. */
	const [said, setSaid] = useState("");
	const titleOf = (id: string) => nav.item(id)?.title ?? "";

	const move = (id: string, to: number) => {
		const from = nav.all.indexOf(id);
		const target = nav.all[to];
		if (target === undefined || to === from) {
			return;
		}
		edit((layout, now) =>
			moveItem(layout, {
				defaults: PRIMARY_NAV_IDS,
				id,
				now,
				place: to < from ? "before" : "after",
				sectionId: NAV_SECTION,
				target,
			})
		);
		setSaid(`${titleOf(id)}, ${to + 1} of ${nav.all.length}`);
	};
	const { drag, start } = useRowDrag(list, nav.all, move);

	return (
		<>
			<ul className="relative" ref={list}>
				{nav.all.map((id, index) => {
					const hidden = nav.hidden.includes(id);
					const title = titleOf(id);
					return (
						<Row
							drag={drag?.id === id ? drag : null}
							hidden={hidden}
							id={id}
							key={id}
							locked={nav.locked.has(id)}
							onGrab={start(id)}
							onStep={(by) => move(id, index + by)}
							onToggle={() => {
								edit((layout, now) =>
									setHidden(layout, {
										hidden: !hidden,
										id,
										locked: nav.locked,
										now,
										sectionId: NAV_SECTION,
									})
								);
								setSaid(`${title} ${hidden ? "shown" : "hidden"}`);
							}}
							roomy={roomy}
							title={title}
						/>
					);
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
			<p className="sr-only" role="status">
				{said}
			</p>
		</>
	);
}

function ResetButton({
	className,
	label,
}: {
	className: string;
	label: string;
}) {
	const edit = useEditNav();
	const layout = useNav()?.layout ?? null;
	return (
		<Button
			className={className}
			disabled={isDefaultLayout(layout, { [NAV_SECTION]: PRIMARY_NAV_IDS })}
			onClick={() => edit((_, now) => emptyLayout(now))}
			variant="secondary"
		>
			{label}
		</Button>
	);
}

const DONE =
	"rounded-full bg-brand font-semibold text-brand-foreground hover:bg-brand/90";

/** From `md` up: the rail itself turns into the list, open until Done or Esc. */
export function CustomiseRail() {
	const box = useRef<HTMLElement>(null);
	useEffect(() => {
		box.current
			?.querySelector<HTMLElement>("[data-row] button")
			?.focus({ preventScroll: true });
		const onKey = (event: globalThis.KeyboardEvent) => {
			// A menu or dialog over the page takes its own Esc. Inside the list a
			// disabled button (Reset, once used) claims every key, so that counts.
			const ours =
				!event.defaultPrevented || box.current?.contains(event.target as Node);
			if (event.key === "Escape" && ours) {
				closeCustomise();
			}
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, []);
	return (
		<section
			aria-labelledby="customise-sidebar"
			className="flex min-h-0 flex-1 flex-col"
			ref={box}
		>
			<div className="shrink-0 px-2.5 pb-3">
				<p className="font-bold text-[15px]" id="customise-sidebar">
					Customise sidebar
				</p>
				<p className="mt-1 text-muted-foreground text-xs leading-snug">
					{HELP}
				</p>
			</div>
			<div
				className="rail-scroll min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain"
				data-row-scroll=""
			>
				<CustomiseList />
			</div>
			<div className="flex shrink-0 flex-wrap gap-2 py-3">
				<ResetButton
					className="flex-1 rounded-full font-semibold"
					label="Reset to default"
				/>
				<Button className={cn(DONE, "flex-1")} onClick={closeCustomise}>
					<CheckIcon aria-hidden="true" data-icon="inline-start" />
					Done
				</Button>
			</div>
		</section>
	);
}

/** On a phone: the same list in a sheet over the page. */
export function CustomiseSheet() {
	const pathname = usePathname();
	const openedOn = useRef(pathname);
	useEffect(() => {
		// Back or Forward under the sheet: it belongs to the page it opened on.
		if (openedOn.current !== pathname) {
			closeCustomise();
		}
	}, [pathname]);
	return (
		<BottomSheet
			actions={
				<>
					<ResetButton
						className="h-9 rounded-full px-4 font-semibold"
						label="Reset"
					/>
					<Button className={cn(DONE, "h-9 px-4")} onClick={closeCustomise}>
						Done
					</Button>
				</>
			}
			onOpenChange={(open) => {
				if (!open) {
					closeCustomise();
				}
			}}
			open
			title="Customise menu"
		>
			<SheetBody className="px-3 pt-3 pb-6">
				<p className="px-3 pb-2 text-muted-foreground text-sm leading-snug">
					{HELP}
				</p>
				<CustomiseList roomy />
			</SheetBody>
		</BottomSheet>
	);
}

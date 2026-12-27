"use client";

import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import {
	CheckIcon,
	EyeIcon,
	EyeOffIcon,
	GripVerticalIcon,
	SlidersHorizontalIcon,
} from "lucide-react";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";

import { useRowDrag } from "@/hooks/use-row-drag";
import { useT } from "@/i18n/provider";
import {
	HOME_WIDGET_TITLES,
	isDefaultWidgets,
	moveWidget,
	resetWidgets,
	toggleWidget,
} from "@/lib/home-widgets";
import { useHomeWidgets } from "./home-widgets-provider";

const HELP = "Drag to reorder. Use the eye to show or hide a widget.";

/** The panel's Customise button; signed out there is nothing to save to. */
export function EditWidgetsButton({ className }: { className?: string }) {
	const t = useT();
	const { editing, setEditing, signedIn } = useHomeWidgets();
	if (!signedIn || editing) {
		return null;
	}
	return (
		<div className={cn("flex justify-end", className)}>
			<button
				className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-semibold text-muted-foreground text-xs outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
				onClick={() => setEditing(true)}
				type="button"
			>
				<SlidersHorizontalIcon aria-hidden="true" className="size-3.5" />
				{t("Customise widgets")}
			</button>
		</div>
	);
}

/**
 * Every widget in the player's order, hidden ones dimmed in place. A row is
 * dragged by its grip, or moved with the arrow keys on it. Every change is
 * saved at once; Done or Esc closes the list.
 */
export function WidgetEditor({ roomy = false }: { roomy?: boolean }) {
	const t = useT();
	const { all, edit, hidden, layout, setEditing } = useHomeWidgets();
	const list = useRef<HTMLUListElement>(null);
	const box = useRef<HTMLElement>(null);
	const [said, setSaid] = useState("");

	const move = (id: string, to: number) => {
		const widget = all.find((w) => w === id);
		if (!widget || to < 0 || to >= all.length) {
			return;
		}
		edit((before, now) => moveWidget(before, widget, to, now));
		setSaid(
			t("{title}, {number} of {count}", {
				count: all.length,
				number: to + 1,
				title: t(HOME_WIDGET_TITLES[widget]),
			})
		);
	};
	const { drag, start } = useRowDrag(list, all, move);

	useEffect(() => {
		box.current
			?.querySelector<HTMLElement>("[data-row] button")
			?.focus({ preventScroll: true });
		const onKey = (event: globalThis.KeyboardEvent) => {
			if (
				event.key === "Escape" &&
				box.current?.contains(event.target as Node)
			) {
				setEditing(false);
			}
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [setEditing]);

	const size = roomy ? "size-11" : "size-9";
	return (
		<section
			aria-labelledby="customise-widgets"
			className="rounded-2xl bg-muted/60 p-4"
			data-widget-editor=""
			ref={box}
		>
			<h2
				className="font-display font-extrabold text-[22px] uppercase leading-none"
				id="customise-widgets"
			>
				{t("Customise widgets")}
			</h2>
			<p className="mt-2 mb-3 text-muted-foreground text-xs leading-snug">
				{t(HELP)}
			</p>
			<ul className="relative" ref={list}>
				{all.map((id, index) => {
					const off = hidden.includes(id);
					const title = t(HOME_WIDGET_TITLES[id]);
					const rowDrag = drag?.id === id ? drag : null;
					const onKeyDown = (event: KeyboardEvent) => {
						if (event.key === "ArrowUp" || event.key === "ArrowDown") {
							event.preventDefault();
							move(id, index + (event.key === "ArrowUp" ? -1 : 1));
						}
					};
					return (
						<li
							className={cn(
								"group/row relative flex items-center rounded-full font-semibold",
								roomy ? "h-11 text-base" : "h-9 text-[15px]",
								rowDrag
									? "z-10 bg-muted shadow-lg"
									: "hover:bg-foreground/[0.05]"
							)}
							data-row={id}
							key={id}
							style={
								rowDrag
									? { transform: `translateY(${rowDrag.dy}px) rotate(-1deg)` }
									: undefined
							}
						>
							<button
								aria-label={t("Move {title}", { title })}
								aria-roledescription="sortable"
								className={cn(
									"grid shrink-0 cursor-grab touch-none place-items-center rounded-full text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing group-hover/row:text-foreground",
									size
								)}
								onKeyDown={onKeyDown}
								onPointerDown={start(id)}
								type="button"
							>
								<GripVerticalIcon aria-hidden="true" className="size-4" />
							</button>
							<span
								className={cn(
									"min-w-0 flex-1 truncate pl-1",
									off && "text-muted-foreground/70"
								)}
							>
								{title}
							</span>
							<button
								aria-label={
									off
										? t("Show {title}", { title })
										: t("Hide {title}", { title })
								}
								aria-pressed={!off}
								className={cn(
									"grid shrink-0 place-items-center rounded-full text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
									size
								)}
								onClick={() => {
									edit((before, now) => toggleWidget(before, id, now));
									setSaid(
										off
											? t("{title} shown", { title })
											: t("{title} hidden", { title })
									);
								}}
								type="button"
							>
								{off ? (
									<EyeOffIcon aria-hidden="true" className="size-4" />
								) : (
									<EyeIcon aria-hidden="true" className="size-4" />
								)}
							</button>
						</li>
					);
				})}
				{drag && drag.line !== null ? (
					<li
						aria-hidden="true"
						className="pointer-events-none absolute inset-x-2 z-20 h-0.5 -translate-y-1/2 rounded-full bg-brand"
						style={{ top: drag.line }}
					/>
				) : null}
			</ul>
			<p className="sr-only" role="status">
				{said}
			</p>
			<div className="mt-3 flex flex-wrap gap-2">
				<Button
					className="flex-1 rounded-full font-semibold"
					disabled={isDefaultWidgets(layout)}
					onClick={() => {
						edit((_, now) => resetWidgets(now));
						setSaid(t("Widgets reset to the default set"));
					}}
					variant="secondary"
				>
					{t("Reset to default")}
				</Button>
				<Button
					className="flex-1 rounded-full bg-brand font-semibold text-brand-foreground hover:bg-brand/90"
					onClick={() => setEditing(false)}
				>
					<CheckIcon aria-hidden="true" data-icon="inline-start" />
					{t("Done")}
				</Button>
			</div>
		</section>
	);
}

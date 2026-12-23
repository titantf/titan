"use client";

import { FLOATING_LAYER } from "@hype/ui/lib/layers";
import { cn } from "@hype/ui/lib/utils";
import { TriangleAlertIcon } from "lucide-react";
import { type RefObject, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import {
	type ListPlace,
	placeList,
	screenBox,
} from "@/components/core/mention-picker/place";

import type { RconUsage, Suggestion, Suggestions } from "./suggest";

const MAX_HEIGHT = 340;
const MIN_WIDTH = 320;

export const suggestionId = (listId: string, at: number) => `${listId}-${at}`;

/** The command being typed, with the argument at the caret marked. */
function Usage({ id, usage }: { id: string; usage: RconUsage }) {
	return (
		<div className="border-b px-3 py-2 text-xs" id={id}>
			<p className="break-words font-mono text-muted-foreground">
				{usage.name}
				{usage.args.map((arg, at) => (
					<span
						className={cn(at === usage.at && "font-semibold text-foreground")}
						// biome-ignore lint/suspicious/noArrayIndexKey: a command can have the same argument twice, and the list never moves.
						key={`${arg}-${at}`}
					>
						{" "}
						{arg}
					</span>
				))}
			</p>
			{usage.description ? (
				<p className="mt-0.5 text-muted-foreground">{usage.description}</p>
			) : null}
		</div>
	);
}

function Row({
	active,
	id,
	item,
	onHover,
	onPick,
}: {
	active: boolean;
	id: string;
	item: Suggestion;
	onHover: () => void;
	onPick: () => void;
}) {
	return (
		// biome-ignore lint/a11y/useKeyWithClickEvents: the text box keeps the focus and answers the keys for the list.
		<div
			aria-selected={active}
			className={cn(
				"cursor-pointer rounded-md px-2 py-1.5",
				active && "bg-accent text-accent-foreground"
			)}
			id={id}
			onClick={onPick}
			onPointerMove={onHover}
			role="option"
			tabIndex={-1}
		>
			<div className="flex items-baseline gap-2">
				<span className="min-w-0 flex-1 break-words font-mono text-sm">
					{item.label}
					{item.args ? (
						<span className="text-muted-foreground"> {item.args}</span>
					) : null}
				</span>
				{item.warns ? (
					<span className="flex shrink-0 items-center gap-1 self-center text-warning text-xs">
						<TriangleAlertIcon aria-hidden className="size-3.5" />
						Asks first
					</span>
				) : null}
				<span className="shrink-0 text-muted-foreground text-xs">
					{item.missing ? "Not on this server" : item.tag}
				</span>
			</div>
			{item.note ? (
				<p className="truncate text-muted-foreground text-xs">{item.note}</p>
			) : null}
		</div>
	);
}

/**
 * The console box's list, under the box or above it, inside what a phone
 * keyboard leaves of the screen. It never takes the focus.
 */
export function SuggestionList({
	active,
	box,
	found,
	listId,
	onHover,
	onPick,
	usageId,
}: {
	/** The chosen row, -1 for none. */
	active: number;
	box: RefObject<HTMLInputElement | null>;
	found: Suggestions;
	listId: string;
	onHover: (at: number) => void;
	onPick: (item: Suggestion) => void;
	usageId: string;
}) {
	const origin = useRef<HTMLDivElement>(null);
	const [place, setPlace] = useState<ListPlace | null>(null);
	useLayoutEffect(() => {
		// Placed in the frame of the portal's own origin, so a dialog that moves
		// its content does not move the list off the box.
		const update = () => {
			const at = box.current?.getBoundingClientRect();
			const frame = origin.current?.getBoundingClientRect();
			if (!(at && frame)) {
				setPlace(null);
				return;
			}
			const next = placeList(at, screenBox(), {
				height: MAX_HEIGHT,
				width: Math.max(at.width, MIN_WIDTH),
			});
			setPlace({
				...next,
				left: next.left - frame.left,
				top: next.top - frame.top,
			});
		};
		update();
		const view = window.visualViewport;
		view?.addEventListener("resize", update);
		view?.addEventListener("scroll", update);
		window.addEventListener("resize", update);
		window.addEventListener("scroll", update, true);
		return () => {
			view?.removeEventListener("resize", update);
			view?.removeEventListener("scroll", update);
			window.removeEventListener("resize", update);
			window.removeEventListener("scroll", update, true);
		};
	}, [box]);

	const { items, usage } = found;
	return createPortal(
		<div
			className={cn(
				"pointer-events-none fixed top-0 left-0 size-0",
				FLOATING_LAYER
			)}
			ref={origin}
		>
			<div
				className={cn(
					"pointer-events-auto absolute flex flex-col overflow-hidden rounded-lg border bg-popover text-popover-foreground shadow-md",
					place?.side === "above" && "-translate-y-full",
					!place && "invisible"
				)}
				// The text box keeps the focus (and a phone its keyboard).
				onPointerDown={(event) => event.preventDefault()}
				style={
					place
						? {
								left: place.left,
								maxHeight: place.maxHeight,
								top: place.top,
								width: place.width,
							}
						: undefined
				}
			>
				{usage ? <Usage id={usageId} usage={usage} /> : null}
				<div
					aria-label="Suggestions"
					className={cn(
						"min-h-0 overflow-y-auto overscroll-contain p-1",
						items.length === 0 && "hidden"
					)}
					id={listId}
					role="listbox"
					tabIndex={-1}
				>
					{items.map((item, at) => (
						<Row
							active={at === active}
							id={suggestionId(listId, at)}
							item={item}
							key={item.key}
							onHover={() => onHover(at)}
							onPick={() => onPick(item)}
						/>
					))}
				</div>
			</div>
		</div>,
		box.current?.closest<HTMLElement>("[role=dialog]") ?? document.body
	);
}

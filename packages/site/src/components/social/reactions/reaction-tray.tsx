"use client";

// From beUI's reaction picker (https://beui.dev/components/motion/reaction-picker),
// MIT licence: apps/web/src/components/beui/LICENSE. Kept: the round tray whose reactions rise in
// one after the other, the spot that slides along under the pointer, the one
// that lifts with its neighbours leaning after it, and its name over it. Ours:
// it stays inside the screen, its buttons are finger-sized on a touch screen,
// and what the viewer has given already is marked.
import type { EmoteLite } from "@hype/contracts/forum";
import { Popover, PopoverContent } from "@hype/ui/components/popover";
import { cn } from "@hype/ui/lib/utils";
import { PlusIcon } from "lucide-react";
import {
	type KeyboardEvent,
	type ReactNode,
	type RefObject,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import { prefersReducedMotion } from "@/lib/a11y";
import { ReactionGlyph } from "./reaction-glyph";

const RISE_MS = 340;
const STAGGER_MS = 35;
const RISE_PX = 12;
const OVERSHOOT = "cubic-bezier(0.34, 1.56, 0.64, 1)";
const ITEM = "[data-tray-item]";

export interface TrayItem {
	emote: EmoteLite;
	/** The viewer has given it. */
	mine: boolean;
}

/** How a reaction stands while the pointer is on number `near`. */
function leaning(index: number, near: number | null): string | undefined {
	if (near === null) {
		return;
	}
	const far = Math.abs(index - near);
	if (far === 0) {
		return "translateY(-6px) scale(1.25)";
	}
	return far === 1 ? "translateY(-2px) scale(1.08)" : undefined;
}

/** The arrow keys, Home and End go from one to the other. */
function onTrayKey(event: KeyboardEvent<HTMLButtonElement>) {
	const all = [
		...(event.currentTarget.parentElement?.querySelectorAll<HTMLElement>(
			ITEM
		) ?? []),
	];
	const at = all.indexOf(event.currentTarget);
	const to = {
		ArrowLeft: (at - 1 + all.length) % all.length,
		ArrowRight: (at + 1) % all.length,
		End: all.length - 1,
		Home: 0,
	}[event.key];
	if (to !== undefined) {
		event.preventDefault();
		all[to]?.focus();
	}
}

function TrayButton({
	children,
	first,
	index,
	label,
	near,
	onNear,
	onPick,
	pressed,
}: {
	children: ReactNode;
	first?: RefObject<HTMLButtonElement | null>;
	index: number;
	label: string;
	near: number | null;
	onNear: (index: number | null) => void;
	onPick: (glyph: Element) => void;
	/** Not set: it is not a reaction (the plus). */
	pressed?: boolean;
}) {
	const glyph = useRef<HTMLSpanElement>(null);
	const lifted = near === index;
	return (
		<button
			aria-label={label}
			aria-pressed={pressed}
			className={cn(
				"relative flex size-[36px] min-w-0 shrink items-center justify-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:size-[44px]",
				pressed && "bg-tint-strong"
			)}
			data-tap=""
			data-tray-item=""
			onBlur={() => onNear(null)}
			onClick={() => {
				if (glyph.current) {
					onPick(glyph.current);
				}
			}}
			onFocus={(event) => {
				if (event.currentTarget.matches(":focus-visible")) {
					onNear(index);
				}
			}}
			onKeyDown={onTrayKey}
			onPointerEnter={(event) => {
				if (event.pointerType === "mouse") {
					onNear(index);
				}
			}}
			ref={first}
			type="button"
		>
			<span
				className="flex transition-transform duration-200 ease-[cubic-bezier(0.34,1.56,0.64,1)] motion-reduce:transition-none"
				ref={glyph}
				style={{ transform: leaning(index, near) }}
			>
				{children}
			</span>
			{lifted ? (
				<span
					aria-hidden="true"
					className="pointer-events-none absolute bottom-full left-1/2 mb-2.5 -translate-x-1/2 whitespace-nowrap rounded-full bg-foreground px-2 py-0.5 font-medium text-[11px] text-background"
				>
					{label}
				</span>
			) : null}
		</button>
	);
}

/** The reactions rise in one after the other as the tray opens. */
function useRise() {
	const tray = useRef<HTMLDivElement>(null);
	useLayoutEffect(() => {
		if (prefersReducedMotion()) {
			return;
		}
		const items = tray.current?.querySelectorAll<HTMLElement>(ITEM) ?? [];
		for (const [index, item] of [...items].entries()) {
			item.animate?.(
				[
					{ opacity: 0, transform: `translateY(${RISE_PX}px) scale(0.6)` },
					{ opacity: 1, transform: "none" },
				],
				{
					delay: index * STAGGER_MS,
					duration: RISE_MS,
					easing: OVERSHOOT,
					fill: "backwards",
				}
			);
		}
	}, []);
	return tray;
}

function Tray({
	first,
	items,
	onMore,
	onPick,
}: {
	first: RefObject<HTMLButtonElement | null>;
	items: readonly TrayItem[];
	onMore: () => void;
	onPick: (item: TrayItem, glyph: Element) => void;
}) {
	const tray = useRise();
	const [near, setNear] = useState<number | null>(null);
	// Where it was last, so that it fades out on the spot.
	const [spot, setSpot] = useState(0);
	const onNear = (index: number | null) => {
		setNear(index);
		if (index !== null) {
			setSpot(index);
		}
	};
	return (
		<div
			className="relative flex min-w-0"
			onPointerLeave={() => setNear(null)}
			ref={tray}
		>
			<span
				aria-hidden="true"
				className={cn(
					"absolute inset-y-0 left-0 rounded-full bg-tint transition-[translate,opacity] duration-200 ease-out motion-reduce:transition-none",
					near === null && "opacity-0"
				)}
				style={{
					translate: `${spot * 100}% 0`,
					width: `${100 / (items.length + 1)}%`,
				}}
			/>
			{items.map((item, index) => (
				<TrayButton
					first={index === 0 ? first : undefined}
					index={index}
					key={item.emote.id}
					label={item.emote.name}
					near={near}
					onNear={onNear}
					onPick={(glyph) => onPick(item, glyph)}
					pressed={item.mine}
				>
					<ReactionGlyph
						className="text-[22px] pointer-coarse:text-[26px]"
						emote={item.emote}
					/>
				</TrayButton>
			))}
			<TrayButton
				index={items.length}
				label="More reactions"
				near={near}
				onNear={onNear}
				onPick={onMore}
			>
				<PlusIcon aria-hidden="true" className="size-5" />
			</TrayButton>
		</div>
	);
}

/**
 * The reaction tray (#6345): the heart, five quick reactions and a plus for
 * all of them. A chunk of its own; what opens it is in use-reaction-tray.tsx.
 */
export function ReactionTray({
	anchor,
	focus,
	items,
	onMore,
	onOpenChange,
	onPick,
	open,
	returnFocus,
}: {
	/** What it stands over. */
	anchor: RefObject<HTMLElement | null>;
	/** Opened by its button: the first reaction takes the focus. */
	focus: boolean;
	items: readonly TrayItem[];
	onMore: () => void;
	onOpenChange: (open: boolean) => void;
	onPick: (item: TrayItem, glyph: Element) => void;
	open: boolean;
	/** False while the full picker opens in its place. */
	returnFocus: () => boolean;
}) {
	const first = useRef<HTMLButtonElement>(null);
	return (
		<Popover onOpenChange={onOpenChange} open={open}>
			<PopoverContent
				align="start"
				anchor={anchor}
				aria-label="Reactions"
				className="w-auto max-w-[calc(100vw-16px)] flex-row gap-0 rounded-full border border-border p-1"
				collisionPadding={8}
				data-reaction-tray=""
				finalFocus={() => (returnFocus() ? anchor.current : false)}
				initialFocus={focus ? first : false}
				side="top"
				sideOffset={8}
			>
				<Tray first={first} items={items} onMore={onMore} onPick={onPick} />
			</PopoverContent>
		</Popover>
	);
}

"use client";

import { HEART_REACTION } from "@hype/contracts/emoji";
import type { EmoteLite, ReactionGroup } from "@hype/contracts/forum";
import {
	type OwnReaction,
	TRAY_REACTIONS,
} from "@hype/contracts/reaction-state";
import {
	lazy,
	type MouseEvent,
	type ReactNode,
	type RefObject,
	Suspense,
	useRef,
	useState,
} from "react";
import {
	loadEmotePopover,
	preloadEmotePopover,
} from "@/components/chat/emote-picker";
import { AskedPart } from "@/components/core/asked-part";
import { preloadChunk } from "@/components/core/lazy-dialog";
import { toast } from "@/lib/toast";
import type { LikeControl } from "../like-button";
import { flyToChip } from "./flight";

const loadTray = () => import("./reaction-tray");
const ReactionTray = lazy(() =>
	loadTray().then((m) => ({ default: m.ReactionTray }))
);
const EmotePopover = lazy(() =>
	loadEmotePopover().then((m) => ({ default: m.EmotePopover }))
);
export const preloadTray = preloadChunk(loadTray);

/** A browser presses the button this long after the finger went up. */
const RELEASE_MS = 120;
/** A press on the open tray's own button closes it, and must not open it. */
const SAME_PRESS_MS = 400;

interface Shown {
	/** The first reaction takes the focus (its button opened it). */
	focus: boolean;
	/** The heart as it was when the tray opened. */
	liked: boolean;
	/** How often the full picker opened: it starts anew each time. */
	picker: number;
	view: "closed" | "picker" | "tray";
}

/**
 * While the finger or the mouse button that opened the tray is still down, and
 * just after, nothing closes it: letting go lands outside the tray.
 */
function useHeldOpen() {
	const held = useRef(false);
	return {
		held,
		start: () => {
			held.current = true;
			const done = new AbortController();
			const free = () => {
				done.abort();
				window.setTimeout(() => {
					held.current = false;
				}, RELEASE_MS);
			};
			for (const end of ["pointerup", "pointercancel"]) {
				document.addEventListener(end, free, { signal: done.signal });
			}
		},
	};
}

/**
 * The reaction tray and the full picker behind its plus, for whatever takes
 * reactions: a post, a comment, a forum reply (they have a heart to hold) and
 * a forum thread (it has none: the red heart is a reaction there). Both load on
 * the first use. Draw `tray` anywhere near.
 */
export function useReactionTray({
	groups,
	heart,
	id,
	onReact,
}: {
	groups: ReactionGroup[];
	/** The heart of the row, if it has one: the tray's heart is that one. */
	heart?: RefObject<LikeControl | null>;
	/** What gets the reactions. */
	id: string;
	onReact: (reaction: OwnReaction) => void;
}) {
	const anchor = useRef<HTMLElement | null>(null);
	const [shown, setShown] = useState<Shown>({
		focus: false,
		liked: false,
		picker: 0,
		view: "closed",
	});
	const [missed, setMissed] = useState(0);
	const [used, setUsed] = useState(false);
	const { held, start } = useHeldOpen();
	const closedAt = useRef(0);
	const toPicker = useRef(false);

	const show = (at: HTMLElement, focus: boolean) => {
		anchor.current = at;
		toPicker.current = false;
		setUsed(true);
		setShown(({ picker }) => ({
			focus,
			liked: heart?.current?.liked ?? false,
			picker,
			view: "tray",
		}));
	};
	const close = () =>
		setShown((now) =>
			now.view === "closed" ? now : { ...now, view: "closed" }
		);

	const isMine = (emote: EmoteLite) =>
		groups.some((g) => g.mine && g.emote.id === emote.id);
	const isHeart = (emote: EmoteLite) =>
		heart !== undefined && emote.id === HEART_REACTION;
	const items = TRAY_REACTIONS.map((emote) => ({
		emote,
		mine: isHeart(emote) ? shown.liked : isMine(emote),
	}));

	const tray: ReactNode = used ? (
		<AskedPart
			key={missed}
			onMissing={() => {
				close();
				setUsed(false);
				setMissed((times) => times + 1);
				toast.error("The reactions did not load.", {
					description:
						"Reload the page to use them. Send or copy what you typed first.",
					id: "menu-did-not-load",
				});
			}}
		>
			<Suspense fallback={null}>
				<ReactionTray
					anchor={anchor}
					focus={shown.focus}
					items={items}
					onMore={() => {
						toPicker.current = true;
						setShown((now) => ({
							...now,
							picker: now.picker + 1,
							view: "picker",
						}));
					}}
					onOpenChange={(open) => {
						if (!(open || held.current)) {
							closedAt.current = performance.now();
							close();
						}
					}}
					onPick={({ emote, mine }, glyph) => {
						close();
						if (isHeart(emote)) {
							heart?.current?.toggle();
							return;
						}
						onReact({ emote, reacted: !mine });
						if (!mine) {
							flyToChip(glyph, id, emote.id);
						}
					}}
					open={shown.view === "tray"}
					returnFocus={() => !toPicker.current}
				/>
			</Suspense>
			<Suspense fallback={null}>
				{shown.picker > 0 ? (
					<EmotePopover
						anchor={anchor}
						exclude={
							new Set(groups.filter((g) => g.mine).map((g) => g.emote.id))
						}
						key={shown.picker}
						onOpenChange={(open) => {
							if (!open) {
								close();
							}
						}}
						onPick={(emote) => {
							if (isHeart(emote)) {
								heart?.current?.like();
							} else {
								onReact({ emote, reacted: true });
							}
						}}
					/>
				) : null}
			</Suspense>
		</AskedPart>
	) : null;

	return {
		/** For the "Add reaction" button. */
		button: {
			"aria-expanded": shown.view !== "closed",
			"aria-haspopup": "dialog" as const,
			onClick: (event: MouseEvent<HTMLElement>) => {
				const same =
					event.currentTarget === anchor.current &&
					performance.now() - closedAt.current < SAME_PRESS_MS;
				if (!same) {
					show(event.currentTarget, true);
				}
			},
			onFocus: preloadTray,
			onPointerEnter: preloadTray,
		},
		/** For a hold on the heart. */
		onHold: (at: HTMLElement) => {
			start();
			show(at, false);
			preloadEmotePopover();
		},
		tray,
	};
}

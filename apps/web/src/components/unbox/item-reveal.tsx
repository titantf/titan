"use client";

import { Button } from "@hype/ui/components/button";
import {
	type CSSProperties,
	type ReactNode,
	useCallback,
	useEffect,
	useRef,
	useState,
	useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";

import { qualityColor } from "@/lib/items";

import {
	ItemRevealCard,
	type RevealItem,
	wantsCalmMotion,
} from "./item-reveal-card";

export interface ItemRevealOptions {
	/** A button before Done, e.g. Equip. Pressing it closes the card too. */
	action?: ReactNode;
	item: RevealItem;
	/** One line under the title, e.g. the rolled level and where it went. */
	line?: string;
	/** The big word under the card, e.g. "Bought". */
	title: string;
}

const noopSubscribe = () => () => undefined;

function useIsClient(): boolean {
	return useSyncExternalStore<boolean>(
		noopSubscribe,
		() => true,
		() => false
	);
}

/**
 * The moment an item is bought in the shop or the market (#852; a chest's
 * pull is shown by the inventory's chest-reel/opening-dialog.tsx): the gift
 * card reveal's stage (brand-cards.css `.bcr`) lit in the item's rarity, with
 * the item card turning over on it (ItemRevealCard) and the words coming in
 * under it. Click, Esc or Done
 * closes it. Call `reveal` from a mutation's onSuccess and render `layer`
 * once, outside any dialog (it is portaled to the body).
 */
export function useItemReveal(): {
	reveal: (opts: ItemRevealOptions) => void;
	layer: ReactNode;
} {
	const isClient = useIsClient();
	const [shown, setShown] = useState<
		(ItemRevealOptions & { id: number }) | null
	>(null);
	const seq = useRef(0);
	const reveal = useCallback((opts: ItemRevealOptions) => {
		seq.current += 1;
		setShown({ ...opts, id: seq.current });
	}, []);
	const layer =
		isClient && shown
			? createPortal(
					<RevealLayer
						key={shown.id}
						onClose={() => setShown(null)}
						opts={shown}
					/>,
					document.body
				)
			: null;
	return { layer, reveal };
}

function RevealLayer({
	opts,
	onClose,
}: {
	opts: ItemRevealOptions;
	onClose: () => void;
}) {
	const [calm] = useState(wantsCalmMotion);
	const [leaving, setLeaving] = useState(false);
	const done = useRef<HTMLButtonElement>(null);
	const close = useCallback(() => {
		setLeaving(true);
		window.setTimeout(onClose, 200);
	}, [onClose]);

	useEffect(() => {
		done.current?.focus({ preventScroll: true });
		const onKey = (e: KeyboardEvent) => {
			if (e.key === "Escape") {
				// A dialog under the card stays open: Esc closes only the card.
				e.stopPropagation();
				close();
			}
		};
		window.addEventListener("keydown", onKey, true);
		return () => window.removeEventListener("keydown", onKey, true);
	}, [close]);

	return (
		// biome-ignore lint/a11y/useKeyWithClickEvents: Esc and the Done button close it from the keyboard.
		// biome-ignore lint/a11y/noNoninteractiveElementInteractions: a click anywhere on the backdrop closes it, like Done.
		<div
			aria-label={opts.title}
			aria-modal="true"
			className="bcr"
			data-calm={calm ? "" : undefined}
			data-leaving={leaving ? "" : undefined}
			onClick={close}
			role="dialog"
			style={{ "--bcr-tint": qualityColor(opts.item.quality) } as CSSProperties}
		>
			<div className="bcr-stage">
				<ItemRevealCard calm={calm} item={opts.item} />
				<div className="bcr-words" role="status">
					<p className="bcr-title">{opts.title}</p>
					{opts.line ? <p className="bcr-line">{opts.line}</p> : null}
				</div>
				{/* The backdrop is dark in both themes, so Done is always light. */}
				<div className="light bcr-words flex max-w-full flex-wrap justify-center gap-2">
					{opts.action}
					<Button onClick={close} ref={done} size="lg" variant="secondary">
						Done
					</Button>
				</div>
			</div>
		</div>
	);
}

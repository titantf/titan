"use client";

import { PreviewCard as PreviewCardPrimitive } from "@base-ui/react/preview-card";
import { cn } from "cn";
import { useRef } from "react";
import { FLOATING_LAYER } from "../lib/layers";

function HoverCard<Payload = unknown>({
	...props
}: PreviewCardPrimitive.Root.Props<Payload>) {
	return <PreviewCardPrimitive.Root data-slot="hover-card" {...props} />;
}

function HoverCardTrigger<Payload = unknown>({
	...props
}: PreviewCardPrimitive.Trigger.Props<Payload>) {
	return (
		<PreviewCardPrimitive.Trigger data-slot="hover-card-trigger" {...props} />
	);
}

function HoverCardContent({
	className,
	side = "bottom",
	sideOffset = 4,
	align = "center",
	alignOffset = 4,
	...props
}: PreviewCardPrimitive.Popup.Props &
	Pick<
		PreviewCardPrimitive.Positioner.Props,
		"align" | "alignOffset" | "side" | "sideOffset"
	>) {
	return (
		<PreviewCardPrimitive.Portal data-slot="hover-card-portal">
			<PreviewCardPrimitive.Positioner
				align={align}
				alignOffset={alignOffset}
				className={FLOATING_LAYER}
				side={side}
				sideOffset={sideOffset}
			>
				<PreviewCardPrimitive.Popup
					className={cn(
						"motion-pop z-50 w-64 origin-(--transform-origin) rounded-lg bg-popover p-2.5 text-popover-foreground text-sm shadow-md outline-hidden",
						className
					)}
					data-slot="hover-card-content"
					{...props}
				/>
			</PreviewCardPrimitive.Positioner>
		</PreviewCardPrimitive.Portal>
	);
}

/** On the backdrop below, so the card's own "outside" rule leaves it alone. */
const BACKDROP_MARK = "data-card-backdrop";

/** A press on the card's backdrop: `HoverCardBackdrop` closes for it. */
function isCardBackdrop(target: EventTarget | null) {
	return target instanceof Element && target.hasAttribute(BACKDROP_MARK);
}

/**
 * The dimmed page behind a card that is a drawer on a phone (menu-phone.css).
 * A hover card has none of its own that can be pressed, so a tap outside went
 * to the page behind, and on an iPhone it closed nothing (#4582). It closes on
 * the whole tap, never on the first touch, so nothing behind it is pressed.
 * Only for a card opened by a press: under a mouse it would end the hover.
 */
function HoverCardBackdrop({ onPress }: { onPress: () => void }) {
	const pressed = useRef(false);
	return (
		<PreviewCardPrimitive.Backdrop
			{...{ [BACKDROP_MARK]: "" }}
			className={cn(
				FLOATING_LAYER,
				"motion-backdrop motion-backdrop-sheet fixed inset-0 touch-none bg-black/40 md:hidden"
			)}
			onClick={(event) => {
				// Not the end of the press that opened the card.
				if (pressed.current || event.detail === 0) {
					onPress();
				}
			}}
			onPointerDown={() => {
				pressed.current = true;
			}}
			style={{ pointerEvents: "auto" }}
		/>
	);
}

/**
 * A handle shares one hover card between many triggers anywhere on the page
 * (each trigger passes its own payload): the item previews use one card for
 * every item picture instead of one per picture.
 */
const createHoverCardHandle = PreviewCardPrimitive.createHandle;
type HoverCardHandle<Payload> = PreviewCardPrimitive.Handle<Payload>;

/** The parts, for a card that needs its own positioner or popup. */
const HoverCardPrimitive = PreviewCardPrimitive;

export {
	createHoverCardHandle,
	HoverCard,
	HoverCardBackdrop,
	HoverCardContent,
	type HoverCardHandle,
	HoverCardPrimitive,
	HoverCardTrigger,
	isCardBackdrop,
};

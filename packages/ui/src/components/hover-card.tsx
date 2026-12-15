"use client";

import { PreviewCard as PreviewCardPrimitive } from "@base-ui/react/preview-card";
import { cn } from "cn";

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
				className="isolate z-50"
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
	HoverCardContent,
	type HoverCardHandle,
	HoverCardPrimitive,
	HoverCardTrigger,
};

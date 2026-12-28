"use client";

import { Dialog as SheetPrimitive } from "@base-ui/react/dialog";
import { Button } from "@hype/ui/components/button";
import { DrawerGrip } from "@hype/ui/components/drawer-grip";
import { closeOnBack } from "@hype/ui/lib/drawer-back";
import { cn } from "cn";
import { XIcon } from "lucide-react";
import type * as React from "react";
import { useEffect, useRef } from "react";

function Sheet({ ...props }: SheetPrimitive.Root.Props) {
	return <SheetPrimitive.Root data-slot="sheet" {...props} />;
}

function SheetTrigger({ ...props }: SheetPrimitive.Trigger.Props) {
	return <SheetPrimitive.Trigger data-slot="sheet-trigger" {...props} />;
}

function SheetClose({ ...props }: SheetPrimitive.Close.Props) {
	return <SheetPrimitive.Close data-slot="sheet-close" {...props} />;
}

function SheetPortal({ ...props }: SheetPrimitive.Portal.Props) {
	return <SheetPrimitive.Portal data-slot="sheet-portal" {...props} />;
}

function SheetOverlay({ className, ...props }: SheetPrimitive.Backdrop.Props) {
	return (
		<SheetPrimitive.Backdrop
			className={cn(
				"motion-backdrop motion-backdrop-sheet fixed inset-0 z-50 bg-black/10 supports-backdrop-filter:backdrop-blur-xs",
				className
			)}
			data-slot="sheet-overlay"
			// Over another window too: only its own backdrop closes a window.
			forceRender
			{...props}
		/>
	);
}

/** A sheet at a side has no handle: this closes it for Back on a phone. */
function CloseOnBack() {
	const close = useRef<HTMLButtonElement>(null);
	useEffect(() => {
		const popup = close.current?.parentElement;
		return popup ? closeOnBack(popup, () => close.current?.click()) : undefined;
	}, []);
	return (
		<SheetPrimitive.Close
			aria-hidden="true"
			className="hidden"
			ref={close}
			tabIndex={-1}
		/>
	);
}

/**
 * A sheet floats as a card: the shared gap (`--sheet-gap`, plus the home
 * indicator at the bottom) from the screen edges and all four corners
 * rounded (`--sheet-radius`), on every side (styles/sheet-motion.css). No
 * outline and no lines inside: space sets its parts apart (titan#543).
 *
 * A bottom sheet is at most half the screen (Jia Wei, 12 Dec 2026: no
 * drawer is ever page-tall) and scrolls inside. For a pinned header and
 * footer, put the content between them in a `min-h-0 flex-1 overflow-y-auto`
 * part; otherwise the whole sheet scrolls. On a phone it has the handle of
 * every other drawer, and is pulled shut by it or by its header (#2887).
 */
function SheetContent({
	className,
	children,
	side = "right",
	showCloseButton = true,
	keepMounted = false,
	...props
}: SheetPrimitive.Popup.Props & {
	side?: "top" | "right" | "bottom" | "left";
	showCloseButton?: boolean;
	/** Keep the popup in the DOM while closed (cheap re-opens). */
	keepMounted?: boolean;
}) {
	const swipeClose = useRef<HTMLButtonElement>(null);
	return (
		<SheetPortal keepMounted={keepMounted}>
			<SheetOverlay />
			<SheetPrimitive.Popup
				className={cn(
					"motion-sheet fixed z-50 flex flex-col gap-4 overflow-hidden rounded-(--sheet-radius) bg-popover bg-clip-padding text-popover-foreground text-sm shadow-lg data-[side=left]:data-ending-style:translate-x-[-2.5rem] data-[side=left]:data-starting-style:translate-x-[-2.5rem] data-[side=right]:data-ending-style:translate-x-[2.5rem] data-[side=right]:data-starting-style:translate-x-[2.5rem] data-[side=bottom]:data-ending-style:translate-y-[2.5rem] data-[side=bottom]:data-starting-style:translate-y-[2.5rem] data-[side=top]:data-ending-style:translate-y-[-2.5rem] data-[side=top]:data-starting-style:translate-y-[-2.5rem] data-[side=bottom]:inset-x-(--sheet-gap) data-[side=top]:inset-x-(--sheet-gap) data-[side=left]:top-(--sheet-gap) data-[side=right]:top-(--sheet-gap) data-[side=top]:top-(--sheet-gap) data-[side=right]:right-(--sheet-gap) data-[side=bottom]:bottom-(--sheet-gap-bottom) data-[side=left]:bottom-(--sheet-gap-bottom) data-[side=right]:bottom-(--sheet-gap-bottom) data-[side=left]:left-(--sheet-gap) data-[side=bottom]:h-auto data-[side=top]:h-auto data-[side=bottom]:max-h-[50dvh] data-[side=left]:w-3/4 data-[side=right]:w-3/4 data-[side=bottom]:overflow-y-auto data-[side=bottom]:overscroll-contain data-ending-style:opacity-0 data-starting-style:opacity-0 data-[side=left]:sm:max-w-sm data-[side=right]:sm:max-w-sm",
					className
				)}
				data-side={side}
				data-slot="sheet-content"
				{...props}
			>
				{side === "bottom" ? (
					<>
						<DrawerGrip
							className="mt-0 -mb-4 shrink-0 self-center"
							onDismiss={() => swipeClose.current?.click()}
						/>
						<SheetPrimitive.Close
							aria-hidden="true"
							className="hidden"
							ref={swipeClose}
							tabIndex={-1}
						/>
					</>
				) : (
					<CloseOnBack />
				)}
				{children}
				{showCloseButton && (
					<SheetPrimitive.Close
						data-slot="sheet-close"
						render={
							<Button
								className="absolute top-3 right-3"
								size="icon-sm"
								variant="ghost"
							/>
						}
					>
						<XIcon />
						<span className="sr-only">Close</span>
					</SheetPrimitive.Close>
				)}
			</SheetPrimitive.Popup>
		</SheetPortal>
	);
}

function SheetHeader({ className, ...props }: React.ComponentProps<"div">) {
	return (
		<div
			className={cn("flex flex-col gap-0.5 p-4", className)}
			data-slot="sheet-header"
			{...props}
		/>
	);
}

function SheetFooter({ className, ...props }: React.ComponentProps<"div">) {
	return (
		<div
			className={cn("mt-auto flex flex-col gap-2 p-4", className)}
			data-slot="sheet-footer"
			{...props}
		/>
	);
}

function SheetTitle({ className, ...props }: SheetPrimitive.Title.Props) {
	return (
		<SheetPrimitive.Title
			className={cn("font-medium text-base text-foreground", className)}
			data-slot="sheet-title"
			{...props}
		/>
	);
}

function SheetDescription({
	className,
	...props
}: SheetPrimitive.Description.Props) {
	return (
		<SheetPrimitive.Description
			className={cn("text-muted-foreground text-sm", className)}
			data-slot="sheet-description"
			{...props}
		/>
	);
}

export {
	Sheet,
	SheetClose,
	SheetContent,
	SheetDescription,
	SheetFooter,
	SheetHeader,
	SheetTitle,
	SheetTrigger,
};

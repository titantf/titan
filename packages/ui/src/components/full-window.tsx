"use client";

import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { cn } from "cn";

/**
 * A window that fills the screen with a look of its own, such as the card a
 * bought item turns over on. It has no backdrop and no close button, so the
 * caller draws a way out. Like every dialog: Tab stays in it, a screen reader
 * skips the page behind it, and focus goes back to what opened it. Not an own
 * `role="dialog"` with `aria-modal`: that only says so.
 */
export function FullWindow({
	className,
	label,
	onClose,
	open,
	...props
}: Omit<DialogPrimitive.Popup.Props, "aria-label" | "className"> & {
	className?: string;
	/** Its name for a screen reader. */
	label: string;
	onClose: () => void;
	open: boolean;
}) {
	return (
		<DialogPrimitive.Root
			onOpenChange={(next) => {
				if (!next) {
					onClose();
				}
			}}
			open={open}
		>
			<DialogPrimitive.Portal>
				<DialogPrimitive.Popup
					aria-label={label}
					className={cn("outline-none", className)}
					data-slot="full-window"
					{...props}
				/>
			</DialogPrimitive.Portal>
		</DialogPrimitive.Root>
	);
}

"use client";

import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { Button } from "@hype/ui/components/button";
import { DrawerGrip } from "@hype/ui/components/drawer-grip";
import { cn } from "cn";
import { XIcon } from "lucide-react";
import type * as React from "react";
import { useRef } from "react";

function Dialog({ ...props }: DialogPrimitive.Root.Props) {
	return <DialogPrimitive.Root data-slot="dialog" {...props} />;
}

function DialogTrigger({ ...props }: DialogPrimitive.Trigger.Props) {
	return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />;
}

function DialogPortal({ ...props }: DialogPrimitive.Portal.Props) {
	return <DialogPrimitive.Portal data-slot="dialog-portal" {...props} />;
}

function DialogClose({ ...props }: DialogPrimitive.Close.Props) {
	return <DialogPrimitive.Close data-slot="dialog-close" {...props} />;
}

function DialogOverlay({
	className,
	...props
}: DialogPrimitive.Backdrop.Props) {
	return (
		<DialogPrimitive.Backdrop
			className={cn(
				"motion-backdrop fixed inset-0 isolate z-50 bg-black/10 supports-backdrop-filter:backdrop-blur-xs",
				className
			)}
			data-slot="dialog-overlay"
			{...props}
		/>
	);
}

function DialogContent({
	className,
	children,
	showCloseButton = true,
	phone = "drawer",
	...props
}: DialogPrimitive.Popup.Props & {
	showCloseButton?: boolean;
	/**
	 * On a phone: a drawer from the bottom (the default, every dialog), or
	 * the dialog's own layout, for one that already fills the screen (the
	 * picture lightbox).
	 */
	phone?: "drawer" | "own";
}) {
	const swipeClose = useRef<HTMLButtonElement>(null);
	const drawer = phone === "drawer";
	return (
		<DialogPortal>
			<DialogOverlay />
			<DialogPrimitive.Popup
				className={cn(
					// One column that never grows past the window, whatever is in it.
					"motion-modal fixed top-1/2 left-1/2 z-50 grid max-h-[calc(100dvh-2rem)] w-full max-w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 grid-cols-1 gap-4 overflow-y-auto overscroll-contain rounded-xl bg-popover p-4 text-popover-foreground text-sm outline-none sm:max-w-sm",
					// The phone drawer scrolls by drawer-phone.css, not by a class,
					// so it opts in to the scroll fade (its edges are set there).
					drawer && "drawer-on-phone scroll-fade",
					className
				)}
				data-slot="dialog-content"
				{...props}
			>
				{drawer ? (
					<>
						{/* Phones: a drawer from the bottom, with a handle to pull it
						    shut. The close button rides on the handle, which stays
						    pinned while the drawer scrolls. */}
						<DrawerGrip onDismiss={() => swipeClose.current?.click()}>
							{showCloseButton ? (
								<DialogPrimitive.Close
									data-slot="dialog-close"
									render={
										<Button
											className="absolute top-0 right-2"
											size="icon-sm"
											variant="ghost"
										/>
									}
								>
									<XIcon />
									<span className="sr-only">Close</span>
								</DialogPrimitive.Close>
							) : null}
						</DrawerGrip>
						<DialogPrimitive.Close
							aria-hidden="true"
							className="hidden"
							ref={swipeClose}
							tabIndex={-1}
						/>
					</>
				) : null}
				{children}
				{showCloseButton && (
					<DialogPrimitive.Close
						data-slot="dialog-close"
						render={
							<Button
								className={cn(
									"absolute top-2 right-2",
									drawer && "max-sm:hidden"
								)}
								size="icon-sm"
								variant="ghost"
							/>
						}
					>
						<XIcon />
						<span className="sr-only">Close</span>
					</DialogPrimitive.Close>
				)}
			</DialogPrimitive.Popup>
		</DialogPortal>
	);
}

function DialogHeader({ className, ...props }: React.ComponentProps<"div">) {
	return (
		<div
			className={cn("flex flex-col gap-2", className)}
			data-slot="dialog-header"
			{...props}
		/>
	);
}

function DialogFooter({
	className,
	showCloseButton = false,
	children,
	...props
}: React.ComponentProps<"div"> & {
	showCloseButton?: boolean;
}) {
	return (
		<div
			className={cn(
				"-mx-4 -mb-4 flex flex-col-reverse gap-2 rounded-b-xl bg-muted/50 p-4 sm:flex-row sm:justify-end",
				className
			)}
			data-slot="dialog-footer"
			{...props}
		>
			{children}
			{showCloseButton && (
				<DialogPrimitive.Close render={<Button variant="outline" />}>
					Close
				</DialogPrimitive.Close>
			)}
		</div>
	);
}

function DialogTitle({ className, ...props }: DialogPrimitive.Title.Props) {
	return (
		<DialogPrimitive.Title
			className={cn("font-medium text-base leading-none", className)}
			data-slot="dialog-title"
			{...props}
		/>
	);
}

function DialogDescription({
	className,
	...props
}: DialogPrimitive.Description.Props) {
	return (
		<DialogPrimitive.Description
			className={cn(
				"text-muted-foreground text-sm *:[a]:underline *:[a]:underline-offset-3 *:[a]:hover:text-foreground",
				className
			)}
			data-slot="dialog-description"
			{...props}
		/>
	);
}

export {
	Dialog,
	DialogClose,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogOverlay,
	DialogPortal,
	DialogTitle,
	DialogTrigger,
};

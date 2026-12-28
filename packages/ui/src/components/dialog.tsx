"use client";

import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { Button } from "@hype/ui/components/button";
import { DrawerGrip } from "@hype/ui/components/drawer-grip";
import { cn } from "cn";
import { XIcon } from "lucide-react";
import type * as React from "react";
import {
	createContext,
	useContext,
	useEffect,
	useId,
	useMemo,
	useReducer,
	useRef,
} from "react";

/**
 * How many titles and descriptions have left the window. Base UI forgets the
 * window's name when any title goes, also when another one took its place: a
 * placeholder's title fades out after the loaded one is in. The one that stays
 * then takes a new id, which tells the window its name again.
 */
const PartsGone = createContext<{ gone: number; onGone: () => void }>({
	gone: 0,
	onGone: () => undefined,
});

function usePartId(id: string | undefined): string {
	const own = useId();
	const { gone, onGone } = useContext(PartsGone);
	useEffect(() => onGone, [onGone]);
	return id ?? `${own}-${gone}`;
}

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
			// Also over another window, which would else run into this one.
			forceRender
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
	const [gone, onGone] = useReducer((count: number) => count + 1, 0);
	const parts = useMemo(() => ({ gone, onGone }), [gone]);
	const drawer = phone === "drawer";
	return (
		<DialogPortal>
			<DialogOverlay />
			<DialogPrimitive.Popup
				className={cn(
					// One column that never grows past the window, whatever is in it.
					// The width leaves a margin at the sides: a wider `sm:max-w-*` of a
					// caller replaces the one in max-w.
					"motion-modal fixed top-1/2 left-1/2 z-50 grid max-h-[calc(100dvh-2rem)] w-full max-w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 grid-cols-1 gap-4 overflow-y-auto overscroll-contain rounded-xl bg-popover p-4 text-popover-foreground text-sm outline-none sm:max-w-sm md:w-[calc(100%-2rem)]",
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
											className="absolute top-1 right-2"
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
				<PartsGone.Provider value={parts}>{children}</PartsGone.Provider>
				{showCloseButton && (
					<DialogPrimitive.Close
						data-slot="dialog-close"
						render={
							<Button
								className={cn(
									"absolute top-2 right-2",
									drawer && "max-md:hidden"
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

function DialogTitle({ className, id, ...props }: DialogPrimitive.Title.Props) {
	const partId = usePartId(id);
	return (
		<DialogPrimitive.Title
			className={cn("font-medium text-base leading-none", className)}
			data-slot="dialog-title"
			id={partId}
			{...props}
		/>
	);
}

function DialogDescription({
	className,
	id,
	...props
}: DialogPrimitive.Description.Props) {
	const partId = usePartId(id);
	return (
		<DialogPrimitive.Description
			className={cn(
				"text-muted-foreground text-sm *:[a]:underline *:[a]:underline-offset-3 *:[a]:hover:text-foreground",
				className
			)}
			data-slot="dialog-description"
			id={partId}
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

"use client";

import { Button } from "@hype/ui/components/button";
import dynamic from "next/dynamic";
import type { ReactNode } from "react";

import type { ConfirmDialogText } from "./confirm-dialog-view";
import type { TriggerElement } from "./lazy-dialog";
import {
	preloadChunk,
	useLazyDialogState,
	useLazyDialogTrigger,
} from "./lazy-dialog";

const loadView = () => import("./confirm-dialog-view");

/* The dialog's code loads on first open (see lazy-dialog.tsx). */
const ConfirmDialogView = dynamic(
	() => loadView().then((m) => m.ConfirmDialogView),
	{ ssr: false }
);

/**
 * The one confirmation dialog of the web app. Controlled (`open` +
 * `onOpenChange`, e.g. opened from a menu item) or with its own `trigger`
 * element (rendered as the dialog trigger, `children` inside it).
 */
export function ConfirmDialog({
	children,
	onConfirm,
	onOpenChange,
	open,
	trigger,
	...text
}: ConfirmDialogText & {
	children?: ReactNode;
	onConfirm: () => void;
	onOpenChange?: (open: boolean) => void;
	open?: boolean;
	trigger?: TriggerElement;
}) {
	const { isOpen, mounted, setOpen } = useLazyDialogState(open, onOpenChange);
	const opener = useLazyDialogTrigger({
		children,
		isOpen,
		onOpen: () => setOpen(true),
		preload: preloadChunk(loadView),
		trigger,
	});
	return (
		<>
			{opener.node}
			{mounted ? (
				<ConfirmDialogView
					{...text}
					finalFocus={trigger ? opener.ref : undefined}
					onConfirm={onConfirm}
					open={isOpen}
					setOpen={setOpen}
				/>
			) : null}
		</>
	);
}

/** Button that asks for confirmation in an alert dialog before running `onConfirm`. */
export function ConfirmButton({
	body,
	children,
	className,
	label,
	title,
	description,
	confirmLabel = "Confirm",
	onConfirm,
	disabled,
	variant = "outline",
	size = "sm",
	destructive = false,
}: {
	/** See ConfirmDialog. */
	body?: ReactNode;
	children: ReactNode;
	className?: string;
	/** Accessible name, required for icon-only buttons. */
	label?: string;
	title: ReactNode;
	description?: ReactNode;
	confirmLabel?: string;
	onConfirm: () => void;
	disabled?: boolean;
	variant?: "outline" | "ghost" | "destructive" | "default" | "secondary";
	size?: "sm" | "xs" | "default" | "icon-sm" | "icon-xs";
	destructive?: boolean;
}) {
	return (
		<ConfirmDialog
			body={body}
			confirmLabel={confirmLabel}
			description={description}
			destructive={destructive}
			onConfirm={onConfirm}
			title={title}
			trigger={
				<Button
					aria-label={label}
					className={className}
					disabled={disabled}
					size={size}
					variant={variant}
				/>
			}
		>
			{children}
		</ConfirmDialog>
	);
}

"use client";

import { type MouseEvent, type ReactNode, useRef, useState } from "react";

import { ConfirmDialog } from "@/components/core/confirm-button";

/** The parts of a window's close event that this reads (Base UI). */
interface CloseDetails {
	cancel: () => void;
	reason: string;
}

/**
 * For a window with work in it that closing would lose. A tap outside closes
 * every window (#4582): this one asks first, once something was entered or
 * chosen in it. Its close button, Escape and a pull close it at once.
 *
 * Put `inside` on the DialogContent and `question` in it.
 */
export function useAskBeforeClose({
	always = false,
	confirmLabel,
	description,
	onOpenChange,
	title,
}: {
	/** Ask even when nothing was touched: it shows something only once. */
	always?: boolean;
	confirmLabel: string;
	description?: ReactNode;
	onOpenChange: (open: boolean) => void;
	title: ReactNode;
}) {
	const [asking, setAsking] = useState(false);
	const touched = useRef(false);
	const touch = () => {
		touched.current = true;
	};
	const change = (open: boolean) => {
		touched.current = false;
		setAsking(false);
		onOpenChange(open);
	};
	return {
		inside: {
			onChangeCapture: touch,
			onClickCapture: (event: MouseEvent) => {
				if ((event.target as Element).closest("button,[role=button]")) {
					touch();
				}
			},
			onDropCapture: touch,
		},
		onOpenChange: (open: boolean, details: CloseDetails) => {
			const lost = always || touched.current;
			if (!open && details.reason === "outside-press" && lost) {
				details.cancel();
				setAsking(true);
				return;
			}
			change(open);
		},
		question: (
			<ConfirmDialog
				confirmLabel={confirmLabel}
				description={description}
				destructive
				onConfirm={() => change(false)}
				onOpenChange={setAsking}
				open={asking}
				title={title}
			/>
		),
	};
}

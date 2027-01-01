"use client";

import {
	cloneElement,
	type HTMLAttributes,
	type ReactElement,
	type ReactNode,
	type RefObject,
	useState,
} from "react";

import { usePhone } from "../hooks/use-media-query";
import { BottomSheet } from "./bottom-sheet";
import { Popover, PopoverContent, PopoverTrigger } from "./popover";

/**
 * A button that opens a popover, and on a phone the same thing as a drawer
 * from the bottom (#1788): a floating box there is cramped and covers what it
 * belongs to. `children` draws the inside for the one or the other: in the
 * drawer a `SheetBody` that scrolls (and what stays pinned around it), with
 * the heading left out, because the drawer has its `title`.
 */
export function PopoverSheet({
	align,
	anchor,
	children,
	className,
	collisionPadding,
	defaultOpen = false,
	fit = false,
	label,
	onKeyDown,
	onOpenChange,
	open: controlled,
	title,
	trigger,
}: {
	align?: "center" | "end" | "start";
	/** Without a trigger: the element it stands by, and gives the focus back to. */
	anchor?: RefObject<HTMLElement | null>;
	children: (sheet: boolean) => ReactNode;
	/** The popover's own classes; the drawer has its own size. */
	className?: string;
	collisionPadding?: number;
	/** Open as it mounts (a popup that loads on the first press). */
	defaultOpen?: boolean;
	/** The drawer is only as high as its content; not with a search field. */
	fit?: boolean;
	/** What the trigger shows; leave out when `trigger` draws its own. */
	label?: ReactNode;
	/** Keys pressed in the popover; a phone has none. */
	onKeyDown?: HTMLAttributes<HTMLDivElement>["onKeyDown"];
	onOpenChange?: (open: boolean) => void;
	open?: boolean;
	/** The drawer's heading, and the popover's name for a screen reader. */
	title: string;
	trigger?: ReactElement;
}) {
	const phone = usePhone();
	const [own, setOwn] = useState(defaultOpen);
	const open = controlled ?? own;
	const change = (next: boolean) => {
		setOwn(next);
		onOpenChange?.(next);
	};
	if (phone) {
		const opener = trigger as
			| ReactElement<HTMLAttributes<HTMLElement>>
			| undefined;
		const props = {
			"aria-expanded": open,
			"aria-haspopup": "dialog" as const,
			onClick: () => change(true),
		};
		return (
			<>
				{opener && label === undefined ? cloneElement(opener, props) : null}
				{opener && label !== undefined
					? cloneElement(opener, props, label)
					: null}
				<BottomSheet
					// The body counts with its own height; as `flex-1` it counts as
					// nothing, and the drawer cuts its text off.
					className={
						fit ? "max-h-fit [&>[data-sheet-body]]:flex-auto" : undefined
					}
					finalFocus={anchor}
					onOpenChange={change}
					open={open}
					title={title}
				>
					{children(true)}
				</BottomSheet>
			</>
		);
	}
	return (
		<Popover onOpenChange={change} open={open}>
			{trigger ? (
				<PopoverTrigger render={trigger}>{label}</PopoverTrigger>
			) : null}
			<PopoverContent
				align={align}
				anchor={anchor}
				aria-label={title}
				className={className}
				collisionPadding={collisionPadding}
				finalFocus={anchor}
				onKeyDown={onKeyDown}
			>
				{children(false)}
			</PopoverContent>
		</Popover>
	);
}

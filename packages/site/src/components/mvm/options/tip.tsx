"use client";

// Explanations that stay out of the way (#1618): hover or focus on a computer,
// tap and hold on a touch screen. A tap still does what the control does.

import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "@hype/ui/components/tooltip";
import { cn } from "@hype/ui/lib/utils";
import { CircleHelpIcon } from "lucide-react";
import {
	type MouseEvent,
	type PointerEvent,
	type ReactElement,
	type ReactNode,
	useEffect,
	useRef,
	useState,
} from "react";
import { touchOpen } from "@/lib/touch-open";

const HOLD_MS = 450;
/** A finger that moves this far is scrolling. */
const SLOP = 10;

/** Opens the tip while a finger holds, and keeps that hold from pressing. */
function useHold(open: () => void) {
	const timer = useRef<number | undefined>(undefined);
	const from = useRef({ x: 0, y: 0 });
	const held = useRef(false);
	const stop = () => window.clearTimeout(timer.current);
	useEffect(() => () => window.clearTimeout(timer.current), []);
	return {
		onClickCapture: (event: MouseEvent) => {
			if (held.current) {
				held.current = false;
				event.preventDefault();
				event.stopPropagation();
			}
		},
		onContextMenu: (event: MouseEvent) => {
			if (held.current) {
				event.preventDefault();
			}
		},
		onPointerCancel: stop,
		onPointerDown: (event: PointerEvent) => {
			held.current = false;
			if (event.pointerType !== "touch") {
				return;
			}
			from.current = { x: event.clientX, y: event.clientY };
			stop();
			timer.current = window.setTimeout(() => {
				held.current = true;
				open();
			}, HOLD_MS);
		},
		onPointerMove: (event: PointerEvent) => {
			const { x, y } = from.current;
			if (Math.hypot(event.clientX - x, event.clientY - y) > SLOP) {
				stop();
			}
		},
		onPointerUp: stop,
	};
}

/** A tip that was opened by touch closes on the next touch anywhere. */
function useCloseOnTouch(open: boolean, close: () => void) {
	const latest = useRef(close);
	latest.current = close;
	useEffect(() => {
		if (!open) {
			return;
		}
		const onDown = () => latest.current();
		document.addEventListener("pointerdown", onDown, true);
		return () => document.removeEventListener("pointerdown", onDown, true);
	}, [open]);
}

/** Whether a tip shows. One that touch opened stays until the next touch. */
function useTip() {
	const [open, setOpen] = useState(false);
	const [touch] = useState(touchOpen);
	useCloseOnTouch(open, () => {
		touch.end();
		setOpen(false);
	});
	return {
		onOpenChange: (
			next: boolean,
			details: { cancel: () => void; reason: string }
		) => {
			if (touch.stays(next, details.reason)) {
				details.cancel();
				return;
			}
			setOpen(next);
		},
		open,
		show: (byTouch: boolean) => {
			if (byTouch) {
				touch.hold();
			}
			setOpen(true);
		},
	};
}

/** The control in `children` with an explanation on it. */
export function Tip({
	children,
	text,
}: {
	children: ReactElement;
	/** Nothing to explain leaves the control as it is. */
	text?: string;
}) {
	const { onOpenChange, open, show } = useTip();
	const hold = useHold(() => show(true));
	if (!text) {
		return children;
	}
	return (
		<Tooltip onOpenChange={onOpenChange} open={open}>
			<TooltipTrigger aria-description={text} render={children} {...hold} />
			<TooltipContent>{text}</TooltipContent>
		</Tooltip>
	);
}

/**
 * A button with nothing to do but to say more: hover, focus or tap it. `Tip`
 * is for a control that does something of its own.
 */
export function TapTip({
	children,
	className,
	tip,
}: {
	/** The button. */
	children: ReactElement;
	/** For the box of the tip. */
	className?: string;
	tip: ReactNode;
}) {
	const { onOpenChange, open, show } = useTip();
	const finger = useRef(false);
	return (
		<Tooltip onOpenChange={onOpenChange} open={open}>
			<TooltipTrigger
				closeOnClick={false}
				onClick={() => {
					show(finger.current);
					finger.current = false;
				}}
				onPointerDown={(event) => {
					finger.current = event.pointerType === "touch";
				}}
				render={children}
			/>
			<TooltipContent className={className}>{tip}</TooltipContent>
		</Tooltip>
	);
}

/** A small icon that says more: hover, focus or tap it. */
export function IconTip({
	children,
	className,
	label,
	text,
}: {
	/** The icon. */
	children: ReactNode;
	className?: string;
	label: string;
	text: string;
}) {
	return (
		<TapTip tip={text}>
			<button
				aria-description={text}
				aria-label={label}
				className={cn(
					"relative inline-flex shrink-0 rounded-full text-muted-foreground transition-colors after:absolute after:-inset-2 pointer-coarse:after:-inset-3 hover:text-foreground focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring",
					className
				)}
				type="button"
			>
				{children}
			</button>
		</TapTip>
	);
}

/** A small question mark beside a label. */
export function InfoTip({
	className,
	label,
	text,
}: {
	className?: string;
	/** What it explains, for its name. */
	label: string;
	text?: string;
}) {
	return text ? (
		<IconTip className={className} label={`About ${label}`} text={text}>
			<CircleHelpIcon className="size-3.5" />
		</IconTip>
	) : null;
}

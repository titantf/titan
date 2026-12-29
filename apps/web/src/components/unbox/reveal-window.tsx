"use client";

import { Button } from "@hype/ui/components/button";
import { FullWindow } from "@hype/ui/components/full-window";
import {
	type CSSProperties,
	type ReactNode,
	useCallback,
	useEffect,
	useRef,
	useState,
} from "react";

import { MAIN_CONTENT_ID } from "@/lib/a11y";
import "@/brand-cards.css";

/** How long the window fades before it goes (bcr-fade, brand-cards.css). */
const LEAVE_MS = 200;
/** The window gives the focus back once it is gone; only then is it known where it went. */
const FOCUS_BACK_MS = 50;

/** The page takes the focus when the button that had it is gone. */
function focusPage() {
	if (document.activeElement === document.body) {
		document.getElementById(MAIN_CONTENT_ID)?.focus({ preventScroll: true });
	}
}

/**
 * The dark window a bought or redeemed item turns over in: the card, its words
 * under it, and Done. A click anywhere, Esc or Done closes it. Tab stays in
 * it, and focus goes back to the button that opened it, or to the page when
 * that button is gone (a bought listing). It draws itself on the body, so a
 * caller renders it beside its own windows, not in them.
 */
export function RevealWindow({
	action,
	calm,
	children,
	line,
	onClose,
	tint,
	title,
}: {
	/** A button before Done, e.g. Equip. Pressing it closes the window too. */
	action?: ReactNode;
	calm: boolean;
	/** The card. */
	children: ReactNode;
	line?: string;
	/** Called when it has faded out. */
	onClose: () => void;
	/** The light behind the card. */
	tint: string;
	title: string;
}) {
	const [leaving, setLeaving] = useState(false);
	const done = useRef<HTMLButtonElement>(null);
	const close = useCallback(() => {
		setLeaving(true);
		window.setTimeout(() => {
			onClose();
			window.setTimeout(focusPage, FOCUS_BACK_MS);
		}, LEAVE_MS);
	}, [onClose]);

	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			if (e.key === "Escape") {
				// A dialog under the card stays open: Esc closes only the card.
				e.stopPropagation();
				close();
			}
		};
		window.addEventListener("keydown", onKey, true);
		return () => window.removeEventListener("keydown", onKey, true);
	}, [close]);

	return (
		<FullWindow
			className="bcr"
			data-calm={calm ? "" : undefined}
			data-leaving={leaving ? "" : undefined}
			initialFocus={done}
			label={title}
			onClick={close}
			onClose={close}
			open={!leaving}
			style={{ "--bcr-tint": tint } as CSSProperties}
		>
			<div className="bcr-stage">
				{children}
				<div className="bcr-words" role="status">
					<p className="bcr-title">{title}</p>
					{line ? <p className="bcr-line">{line}</p> : null}
				</div>
				{/* The backdrop is dark in both themes, so Done is always light. */}
				<div className="light bcr-words flex max-w-full flex-wrap justify-center gap-2">
					{action}
					{/* Its click closes the window, as one anywhere on it. */}
					<Button ref={done} size="lg" variant="secondary">
						Done
					</Button>
				</div>
			</div>
		</FullWindow>
	);
}

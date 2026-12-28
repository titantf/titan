"use client";

import { Button } from "@hype/ui/components/button";
import { ArrowUpIcon } from "lucide-react";
import { useEffect, useId, useState, useSyncExternalStore } from "react";

import { MAIN_CONTENT_ID, scrollBehavior } from "@/lib/a11y";

/** How far down (in screens) the back-to-top button appears. */
const SCREENS_DOWN = 2;

// Every endless list asks for the button; only the first one on the page
// draws it, so two lists never stack two buttons.
let owners: string[] = [];
const listeners = new Set<() => void>();
const emit = () => {
	for (const listener of listeners) {
		listener();
	}
};
const subscribe = (listener: () => void) => {
	listeners.add(listener);
	return () => listeners.delete(listener);
};
const firstOwner = () => owners[0];
const noOwner = () => undefined;

/** A round "Back to top" button, after the page has been scrolled far. */
export function BackToTop() {
	const id = useId();
	const owner = useSyncExternalStore(subscribe, firstOwner, noOwner);
	const [shown, setShown] = useState(false);
	useEffect(() => {
		owners = [...owners, id];
		emit();
		return () => {
			owners = owners.filter((other) => other !== id);
			emit();
		};
	}, [id]);
	useEffect(() => {
		if (owner !== id) {
			return;
		}
		// Once a frame, when the browser lays the page out anyway: reading the
		// scroll place at mount made it do that one more time (#1459).
		let frame = 0;
		const check = () => {
			frame = 0;
			setShown(window.scrollY > window.innerHeight * SCREENS_DOWN);
		};
		const ask = () => {
			frame ||= window.requestAnimationFrame(check);
		};
		ask();
		window.addEventListener("scroll", ask, { passive: true });
		return () => {
			window.cancelAnimationFrame(frame);
			window.removeEventListener("scroll", ask);
		};
	}, [id, owner]);
	if (owner !== id || !shown) {
		return null;
	}
	return (
		<Button
			aria-label="Back to top"
			className="corner-float fixed right-[1.375rem] z-30 mb-(--corner-lift) rounded-full shadow-lg"
			data-not-new=""
			onClick={() => {
				window.scrollTo({ behavior: scrollBehavior(), top: 0 });
				// Keyboard focus goes back to the top too.
				document
					.getElementById(MAIN_CONTENT_ID)
					?.focus({ preventScroll: true });
			}}
			size="icon"
			title="Back to top"
			variant="secondary"
		>
			<ArrowUpIcon />
		</Button>
	);
}

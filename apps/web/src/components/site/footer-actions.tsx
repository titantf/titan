"use client";

// The actions of a part of a window, shown in the window's footer next to its
// main button (#7075): in the part itself they looked like one more setting
// and could scroll out of view. The window gives the place, the part fills it.

import { createContext, type ReactNode, useContext } from "react";
import { createPortal } from "react-dom";

/** Undefined where no window gives a place, null until its footer is there. */
const Place = createContext<HTMLElement | null | undefined>(undefined);

export const FooterPlace = Place.Provider;

export function FooterActions({ children }: { children: ReactNode }) {
	const place = useContext(Place);
	if (place === undefined) {
		return children;
	}
	return place && createPortal(children, place);
}

/** The row they stand in: the buttons, and a note after them. On a phone the
 * note has a line of its own above them. */
export function ActionRow({
	children,
	label,
	note,
}: {
	children: ReactNode;
	label: string;
	note?: ReactNode;
}) {
	return (
		<section
			aria-label={label}
			className="flex min-w-0 flex-wrap items-center gap-2"
		>
			{children}
			{note ? (
				<div className="flex min-w-0 items-center gap-1.5 text-pretty text-muted-foreground text-xs max-md:order-first max-md:basis-full">
					{note}
				</div>
			) : null}
		</section>
	);
}

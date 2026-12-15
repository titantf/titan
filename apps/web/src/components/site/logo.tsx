import { cn } from "@hype/ui/lib/utils";

import {
	BLADE_PATHS,
	GRIP_PATH,
	GUARD_INNER_PATH,
	GUARD_PATHS,
	MARK_VIEW_BOX,
} from "@/lib/brand-mark";

/*
 * The Titan logo: a sword whose cross guard is a T (geometry and its viewBox
 * in lib/brand-mark.ts, shared with the proxy's status page). It is one
 * colour, so it takes the current text colour: white on Titan blue or on a
 * dark page, ink on a light page.
 */

/**
 * The mark's shapes, in the brand file's own coordinates. `small` is the cut
 * for sizes under about 48px: the same outline with heavier lines, because the
 * file's 20-unit lines fall under one pixel there. `tiny` is the cut for
 * badges and chips under about 16px: heavier again, so the T still reads.
 */
export function MarkShapes({
	small = false,
	tiny = false,
}: {
	small?: boolean;
	tiny?: boolean;
}) {
	if (tiny) {
		return <TinyMarkShapes />;
	}
	const line = small ? 40 : 20;
	return (
		<>
			<g
				fill="currentColor"
				stroke="currentColor"
				strokeLinecap="round"
				strokeLinejoin="round"
				strokeWidth="5"
			>
				{BLADE_PATHS.map((d) => (
					<path d={d} key={d} />
				))}
			</g>
			<g
				fill="none"
				stroke="currentColor"
				strokeLinejoin="round"
				strokeWidth={line}
			>
				<path d={GRIP_PATH} strokeWidth={small ? 28 : 20} />
				<circle cx="536.8" cy="97.8" r="42.3" strokeWidth="40" />
				{GUARD_PATHS.map((d) => (
					<path d={d} key={d} />
				))}
				{small ? null : <path d={GUARD_INNER_PATH} strokeLinecap="round" />}
			</g>
		</>
	);
}

/** The tiny cut: the same geometry with lines heavy enough for 10 to 16px. */
function TinyMarkShapes() {
	return (
		<>
			<g
				fill="currentColor"
				stroke="currentColor"
				strokeLinecap="round"
				strokeLinejoin="round"
				strokeWidth="14"
			>
				{BLADE_PATHS.map((d) => (
					<path d={d} key={d} />
				))}
			</g>
			<g fill="none" stroke="currentColor" strokeLinejoin="round">
				<path d={GRIP_PATH} strokeWidth="48" />
				<circle cx="536.8" cy="97.8" r="38" strokeWidth="60" />
				{/* 52 keeps the guard's outer corners inside MARK_VIEW_BOX. */}
				{GUARD_PATHS.map((d) => (
					<path d={d} key={d} strokeWidth="52" />
				))}
			</g>
		</>
	);
}

/**
 * The Titan mark on its own, in the current text colour. Size it by height.
 * Decoration only; the element around it carries the name.
 */
export function TitanMark({
	className,
	small = false,
	tiny = false,
}: {
	className?: string;
	small?: boolean;
	/** The heaviest cut, for 10 to 16px badges and chips. */
	tiny?: boolean;
}) {
	return (
		<svg
			aria-hidden="true"
			className={cn("h-12 w-auto shrink-0", className)}
			viewBox={MARK_VIEW_BOX}
		>
			<MarkShapes small={small} tiny={tiny} />
		</svg>
	);
}

/**
 * The mark in a square slot, with no tile or background behind it: the bare
 * sword in the text colour (white on a dark page, ink on a light one), never
 * the team colour.
 * `aria-hidden`; the link around it carries the name. Size it with `size-*`;
 * pass `small` under about 48px.
 */
export function LogoMark({
	className,
	small = false,
}: {
	className?: string;
	small?: boolean;
}) {
	return (
		<span
			aria-hidden="true"
			className={cn("block size-9 shrink-0 text-foreground", className)}
		>
			<svg
				aria-hidden="true"
				className="size-full p-[4%]"
				viewBox="170 28 740 1008"
			>
				<MarkShapes small={small} />
			</svg>
		</span>
	);
}

/**
 * The lockup: the mark and the name. It scales with the font size, so size it
 * with a text size (`text-[3rem]` makes a 3rem tall mark).
 */
export function Logo({ className }: { className?: string }) {
	return (
		<span
			aria-hidden="true"
			className={cn(
				"inline-flex items-center gap-[0.22em] text-[3rem] leading-none",
				className
			)}
		>
			<LogoMark className="size-[1em]" small />
			<span className="font-display font-extrabold text-[0.5em] text-foreground uppercase leading-none">
				Titan
			</span>
		</span>
	);
}

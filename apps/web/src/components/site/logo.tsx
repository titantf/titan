import { cn } from "@hype/ui/lib/utils";

/**
 * The Titan logo: a sword whose cross guard is a T. The geometry is the
 * visible layer of the brand file, copied to `public/brand/logo.svg` (source:
 * `Titan 3/logo.svg`, 1080 x 1080 artboard); nothing is redrawn. It is one
 * colour, so it takes the current text colour: white on Titan blue or on a
 * dark page, ink on a light page.
 */
const BLADE_PATHS = [
	"M532.2 1024.5 451.2 910.8 484 355.8l48.3-11.7z",
	"M484 355.8 368.7 331.4l21.5-64.8c.7-2 2.5-3.4 4.6-3.4l142-4.7z",
	"M542.2 1024.5V344.1l48.3 11.7 32.8 555z",
	"m590.5 355.7-53.7-97.2 142.9 4.7c2.1.1 3.9 1.4 4.6 3.4l21.5 64.8z",
] as const;
const GRIP_PATH = "M493.3 258.5v-144M581.3 258.5v-144";
const GUARD_PATHS = [
	"m613.3 912.6 129.3-23.7c1-.2 1.8-1.2 1.6-2.2l-51.4-420.4c-.1-1 .5-2 1.5-2.2l188-43.2c.9-.2 1.6-1 1.6-1.9V297.2c0-1.3-1.2-2.2-2.4-2l-175.7 36.1-115.3 24.4",
	"m456.7 910.8-119.3-21.9c-1-.2-1.8-1.2-1.6-2.2l51.4-420.4c.1-1-.5-2-1.5-2.2l-188-43.2c-.9-.2-1.6-1-1.6-1.9V297.2c0-1.3 1.2-2.2 2.4-2l175.7 36.1L484 355.8",
] as const;
const GUARD_INNER_PATH = "m743.9 884.1-36.7-419.7M336.1 884.1l36.7-419.7";

/** The mark's box in the brand file's coordinates (for an `<svg viewBox>`). */
export const MARK_VIEW_BOX = "170 28 740 1008";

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
			className={cn("text-foreground block size-9 shrink-0", className)}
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
			<span className="font-display text-foreground text-[0.5em] leading-none font-extrabold uppercase">
				titan
			</span>
		</span>
	);
}

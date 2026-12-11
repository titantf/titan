import { cn } from "cn";

/*
 * The Titan mark: a sword whose cross guard is a T. Same geometry as the
 * website's logo (apps/web/src/components/site/logo.tsx, from the brand file);
 * nothing is redrawn. One colour: it takes the current text colour.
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

/**
 * The mark on its own. `small` is the cut for sizes under about 48px: the same
 * outline with heavier lines. Decoration only; size it by height.
 */
export function TitanMark({
	className,
	small = false,
}: {
	className?: string;
	small?: boolean;
}) {
	const line = small ? 40 : 20;
	return (
		<svg
			aria-hidden="true"
			className={cn("h-12 w-auto shrink-0", className)}
			viewBox="170 28 740 1008"
		>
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
		</svg>
	);
}

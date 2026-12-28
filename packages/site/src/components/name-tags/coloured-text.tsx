// The one renderer of legacy colour codes on the site. Item names, name
// tags and titles carry `#rrggbb` codes (@hype/contracts/colour-codes);
// `ColouredText` draws them as coloured runs and never shows a code. Places
// that take a plain string (aria-label, alt, title, search, notifications)
// use `plainText` from the same module.
import {
	type ColourRun,
	colourRuns,
	hasColourCodes,
	plainText,
} from "@hype/contracts/colour-codes";
import { cn } from "@hype/ui/lib/utils";

import { HeartText } from "../social/heart-text";
import { runsStyle, themed } from "./tag-style";

export { plainText } from "@hype/contracts/colour-codes";

/**
 * Coloured runs in their legacy colours (`runsStyle`): each run as the game
 * draws it, on TF2's chat fill in a theme that cannot carry them. A run
 * without a colour keeps the surrounding text colour.
 */
export function ColouredRuns({
	className,
	plainClassName,
	runs: source,
}: {
	className?: string;
	/** Class of a run without a colour (a name tag mutes it). */
	plainClassName?: string;
	runs: ColourRun[];
}) {
	const { dark, light, runs } = runsStyle(source);
	return (
		<span
			className={cn(
				"font-normal",
				(light.fill || dark.fill) && "rounded-[0.25em]",
				light.fill && "px-[0.3em]",
				light.fill && !dark.fill && "dark:px-0",
				!light.fill && dark.fill && "dark:px-[0.3em]",
				className
			)}
			style={{ backgroundColor: themed(light.fill, dark.fill) }}
		>
			{runs.map((run, index) => {
				const color = themed(
					light.colors[index] ?? null,
					dark.colors[index] ?? null
				);
				return (
					<span
						className={color ? undefined : plainClassName}
						// biome-ignore lint/suspicious/noArrayIndexKey: runs never reorder
						key={index}
						style={color ? { color } : undefined}
					>
						<HeartText>{run.text}</HeartText>
					</span>
				);
			})}
		</span>
	);
}

/**
 * A name as written, codes drawn as colours: "Name Tag: #3379852#3b9aab0..."
 * reads "Name Tag: 2021" with "2021" in four blues. Text without codes is
 * returned as is, so the place keeps its own colour and weight; so is the
 * text before the first code, which has no colour of its own.
 */
export function ColouredText({
	className,
	text,
}: {
	className?: string;
	text: string | null | undefined;
}) {
	if (!hasColourCodes(text)) {
		return <HeartText>{plainText(text)}</HeartText>;
	}
	const runs = colourRuns(text);
	const lead = runs[0]?.color === "" ? runs[0] : null;
	const coloured = lead ? runs.slice(1) : runs;
	return (
		<>
			{lead ? <HeartText>{lead.text}</HeartText> : null}
			{coloured.length > 0 ? (
				<ColouredRuns className={className} runs={coloured} />
			) : null}
		</>
	);
}

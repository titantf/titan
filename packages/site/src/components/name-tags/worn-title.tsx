import { plainText } from "@hype/contracts/colour-codes";
import { levelSuffix } from "@hype/contracts/item-styles";
import {
	titleGradientOf,
	titleGradientStyle,
} from "@hype/contracts/title-gradient";
import { isRoleMarkTitleKey } from "@hype/contracts/title-keys";
import type { TitleRef } from "@hype/contracts/titles-catalog";
import { unusualLine } from "@hype/contracts/unusual-effects";
import { cn } from "@hype/ui/lib/utils";
import { SparklesIcon } from "lucide-react";
import type { CSSProperties } from "react";

import { HeartText } from "../social/heart-text";
import { ColouredRuns } from "./coloured-text";
import { TAG_FILL_DARK, themed } from "./tag-style";

/**
 * Some name rows have no gap: keep the title off the last letter. One block, so
 * a row that cuts its line with "…" leaves out the whole title, never half of
 * its dark fill (#1415).
 */
const BASE =
	"ms-[0.3em] inline-block shrink-0 whitespace-nowrap font-normal text-[0.9em]";

/**
 * The title a player wears (#945), right after their name: its words in its
 * colour, painted like a name tag (`ColouredRuns`: on TF2's chat fill where a
 * theme cannot carry the colour).
 *
 * A title with a gradient (#1343: the Titan+ title, each title of the day,
 * or a title's own spec; contracts/title-gradient.ts) shimmers instead: a
 * text-clipped gradient (flair.css `.flair-name--spectrum`, titles.css
 * `.title-gradient`) in the same stops and loop the game draws. A sweep gives
 * each letter its own colour, moving left to right (#1321, like the game's
 * title drawn letter by letter); a pulse turns the whole word through the
 * stops. The stops are light, so on the light theme it sits on TF2's dark
 * chat fill, like a tag that fails there; the dark theme has no fill.
 * Reduced motion keeps the gradient, still.
 *
 * A title that only repeats a role (Titan+, Admin, Mod, Contributor) is not
 * drawn: the role's symbol beside the name says it (#1502). With the level its
 * owner shows ("Admin Lv 5", item styles, #1678) it says more, so it is drawn.
 *
 * A title whose owner picked still colours (#1678) is one plain colour, also
 * where its key has a gradient of its own.
 *
 * An Unusual title (#1449) has a small mark after its words that names its
 * effect; the mark is in the title's block, so a cut line drops both.
 */
export function WornTitle({
	className,
	title,
}: {
	className?: string;
	title?: TitleRef | null;
}) {
	const words = plainText(title?.name ?? "").trim();
	if (!(title && words)) {
		return null;
	}
	const level = levelSuffix(title.level);
	if (isRoleMarkTitleKey(title.key) && !level) {
		return null;
	}
	const name = `${words}${level}`;
	if (!title.unusual) {
		return <TitleWords className={className} name={name} title={title} />;
	}
	const effect = unusualLine(title.unusual);
	return (
		<span
			className={cn("inline-block shrink-0 whitespace-nowrap", className)}
			title={effect}
		>
			<TitleWords name={name} title={title} />
			<SparklesIcon
				aria-hidden
				className="ms-[0.2em] inline-block size-[0.8em] align-[-0.05em] text-[#8650AC] dark:text-[#B98FD6]"
			/>
			<span className="sr-only">, {effect}</span>
		</span>
	);
}

/** The words of a title in its colour or gradient. */
function TitleWords({
	className,
	name,
	title,
}: {
	className?: string;
	/** The words, without colour codes, and the level when it is shown. */
	name: string;
	title: TitleRef;
}) {
	const gradient = title.still ? null : titleGradientOf(title);
	if (gradient) {
		const look = titleGradientStyle(gradient);
		return (
			<span
				className={cn(BASE, "rounded-[0.25em] px-[0.3em] dark:px-0", className)}
				style={{ backgroundColor: themed(TAG_FILL_DARK, null) }}
			>
				<span
					className={cn("flair-name--spectrum flair-anim", look.className)}
					data-title-gradient={gradient.mode}
					style={look.style as CSSProperties}
				>
					<HeartText>{name}</HeartText>
				</span>
			</span>
		);
	}
	return (
		<ColouredRuns
			className={cn(BASE, className)}
			runs={[{ color: title.color ?? "", text: name }]}
		/>
	);
}

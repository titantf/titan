import type {
	TitleIcon,
	TitleRef,
	TitleTone,
} from "@hype/contracts/titles-catalog";
import { titleDef, titleTooltip } from "@hype/contracts/titles-catalog";
import { cn } from "@hype/ui/lib/utils";
import type { LucideIcon } from "lucide-react";
import {
	ClockIcon,
	CoinsIcon,
	CrownIcon,
	GiftIcon,
	HeartIcon,
	LifeBuoyIcon,
	ListChecksIcon,
	ScrollTextIcon,
	StoreIcon,
	ZapIcon,
} from "lucide-react";

const ICONS: Record<TitleIcon, LucideIcon> = {
	checks: ListChecksIcon,
	clock: ClockIcon,
	coins: CoinsIcon,
	crown: CrownIcon,
	gift: GiftIcon,
	heart: HeartIcon,
	lifebuoy: LifeBuoyIcon,
	scroll: ScrollTextIcon,
	store: StoreIcon,
	zap: ZapIcon,
};

/** Class that sets the tone's fill (titles.css). */
export const titleToneClass = (tone: TitleTone): string =>
	`title-tone--${tone}`;

/** The drawing of a title, in the current text colour. */
export function TitleGlyph({
	className,
	icon,
}: {
	className?: string;
	icon: TitleIcon;
}) {
	const Icon = ICONS[icon];
	return <Icon aria-hidden="true" className={className} strokeWidth={2.4} />;
}

/**
 * The chip beside a player's name while they hold a title: a filled pill in
 * the title's tone with its icon and short name, the sibling of the birthday
 * badge (same height, same place after the name). One chip per player: their
 * highest-priority title, with the others in the tooltip.
 *
 * In name rows (`label` off) a phone shows the icon alone; the chip's
 * accessible name always says the title. `label` is the roomy form for the
 * profile header. An id this build does not know renders nothing. Styles:
 * titles.css.
 */
export function TitleChip({
	className,
	label = false,
	title,
}: {
	className?: string;
	label?: boolean;
	title: TitleRef;
}) {
	const def = titleDef(title.id);
	if (!def) {
		return null;
	}
	const tooltip = titleTooltip(title);
	return (
		<span
			aria-label={tooltip}
			className={cn(
				"title-fill title-chip",
				titleToneClass(def.tone),
				label ? "title-chip--label" : "title-chip--dot",
				className
			)}
			role="img"
			title={tooltip}
		>
			<TitleGlyph className="title-chip__icon" icon={def.icon} />
			<span aria-hidden="true" className="title-chip__name">
				{def.name}
			</span>
		</span>
	);
}

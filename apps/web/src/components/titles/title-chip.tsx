import { catalogueTitleGradient } from "@hype/contracts/title-gradient";
import {
	type TitleGlobeIcon,
	type TitleIcon,
	type TitleRef,
	type TitleTone,
	titleDef,
	titleTooltip,
} from "@hype/contracts/titles-catalog";
import { cn } from "@hype/ui/lib/utils";
import {
	AwardIcon,
	ClockIcon,
	CoinsIcon,
	GiftIcon,
	HeartIcon,
	LifeBuoyIcon,
	ListChecksIcon,
	type LucideIcon,
	ScrollTextIcon,
	StoreIcon,
	ZapIcon,
} from "lucide-react";
import type { CSSProperties } from "react";

const ICONS: Record<Exclude<TitleIcon, TitleGlobeIcon>, LucideIcon> = {
	checks: ListChecksIcon,
	clock: ClockIcon,
	coins: CoinsIcon,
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

/**
 * The title's own colours as the fill of a `title-fill` surface, standing
 * still (a plaque's medal moves, title-plaque.tsx). Undefined for a title the
 * catalogue does not know: its tone's flat fill stays.
 */
export function titleFillStyle(id: string): CSSProperties | undefined {
	const gradient = catalogueTitleGradient(id);
	if (!gradient) {
		return;
	}
	const stops = gradient.stops.map((stop) => `#${stop}`).join(", ");
	const fill: Record<string, string> = {
		"--title-fill": `linear-gradient(100deg, ${stops})`,
	};
	return fill as CSSProperties;
}

const isGlobe = (icon: TitleIcon): icon is TitleGlobeIcon =>
	icon.startsWith("globe-");

/**
 * The drawing of a title, in the current text colour. A region owner has a
 * globe turned to its region (public/title-globes.svg, #1432).
 */
export function TitleGlyph({
	className,
	icon,
}: {
	className?: string;
	icon: TitleIcon;
}) {
	if (isGlobe(icon)) {
		return (
			<svg aria-hidden="true" className={className} viewBox="0 0 24 24">
				<use href={`/title-globes.svg#${icon}`} />
			</svg>
		);
	}
	const Icon = ICONS[icon] ?? AwardIcon;
	return <Icon aria-hidden="true" className={className} strokeWidth={2.4} />;
}

/**
 * The chip beside a player's name while they hold a title: a filled pill in
 * the title's colours with its icon and short name, the sibling of the birthday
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
			style={titleFillStyle(def.id)}
			title={tooltip}
		>
			<TitleGlyph className="title-chip__icon" icon={def.icon} />
			<span aria-hidden="true" className="title-chip__name">
				{def.name}
			</span>
		</span>
	);
}

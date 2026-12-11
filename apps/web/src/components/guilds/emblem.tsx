import type { GuildEmblem as EmblemKey } from "@hype/contracts/guilds-limits";
import { cn } from "@hype/ui/lib/utils";
import type { LucideIcon } from "lucide-react";
import {
	CrosshairIcon,
	CrownIcon,
	FlameIcon,
	RocketIcon,
	ShieldIcon,
	SkullIcon,
	StarIcon,
	SwordIcon,
	WrenchIcon,
	ZapIcon,
} from "lucide-react";

export const EMBLEM_ICONS: Record<EmblemKey, LucideIcon> = {
	bolt: ZapIcon,
	crosshair: CrosshairIcon,
	crown: CrownIcon,
	flame: FlameIcon,
	rocket: RocketIcon,
	shield: ShieldIcon,
	skull: SkullIcon,
	star: StarIcon,
	sword: SwordIcon,
	wrench: WrenchIcon,
};

export const EMBLEM_LABELS: Record<EmblemKey, string> = {
	bolt: "Bolt",
	crosshair: "Crosshair",
	crown: "Crown",
	flame: "Flame",
	rocket: "Rocket",
	shield: "Shield",
	skull: "Skull",
	star: "Star",
	sword: "Sword",
	wrench: "Wrench",
};

/** The guild emblem: the icon in white on the guild colour. */
export function GuildEmblem({
	className,
	color,
	emblem,
}: {
	className?: string;
	color: string;
	emblem: string;
}) {
	const Icon = EMBLEM_ICONS[emblem as EmblemKey] ?? ShieldIcon;
	return (
		<span
			aria-hidden
			className={cn(
				"inline-flex size-9 shrink-0 items-center justify-center rounded-lg text-white",
				className
			)}
			style={{ backgroundColor: color }}
		>
			<Icon className="size-1/2" />
		</span>
	);
}

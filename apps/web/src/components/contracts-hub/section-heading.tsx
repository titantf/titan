import { cn } from "@hype/ui/lib/utils";
import {
	CircleCheckIcon,
	CirclePlusIcon,
	CircleSlashIcon,
	LockIcon,
	type LucideIcon,
	PlayIcon,
} from "lucide-react";

import {
	type HubSection,
	SECTION_TITLE,
	type SectionList,
} from "./hub-sections";

/** The sign and colour of each part of the list, the same in every view. */
export const SECTION_LOOK: Record<
	HubSection,
	{ Icon: LucideIcon; mark: string }
> = {
	active: { Icon: PlayIcon, mark: "bg-primary text-primary-foreground" },
	available: { Icon: CirclePlusIcon, mark: "bg-foreground text-background" },
	completed: { Icon: CircleCheckIcon, mark: "bg-success text-background" },
	ended: {
		Icon: CircleSlashIcon,
		mark: "bg-tint-strong text-muted-foreground",
	},
	locked: { Icon: LockIcon, mark: "bg-tint-strong text-muted-foreground" },
};

/** "Active 3", with the part's own sign; the active one is the biggest. */
export function SectionHeading({
	section,
	id,
}: {
	section: SectionList;
	id: string;
}) {
	const { Icon, mark } = SECTION_LOOK[section.id];
	const main = section.id === "active";
	return (
		<div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 pb-3">
			<span
				aria-hidden="true"
				className={cn(
					"grid shrink-0 place-items-center rounded-lg",
					main ? "size-8 [&>svg]:size-4.5" : "size-6 [&>svg]:size-3.5",
					mark
				)}
			>
				<Icon />
			</span>
			<h2
				className={cn(
					"font-display font-extrabold uppercase leading-none",
					main ? "text-2xl" : "text-lg",
					section.id === "locked" && "text-muted-foreground"
				)}
				id={id}
			>
				{SECTION_TITLE[section.id]}
			</h2>
			<span className="font-semibold text-muted-foreground text-sm tabular-nums">
				{section.list.length}
			</span>
			{section.ready > 0 ? (
				<span className="font-semibold text-sm text-success">
					{section.ready} to claim
				</span>
			) : null}
		</div>
	);
}

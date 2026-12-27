import { cn } from "@hype/ui/lib/utils";

import type { TfClass } from "@/lib/class-avatar";

import type { LobbyTeam } from "./lobby-look";
import "@/servers-list.css";

/**
 * A class's portrait: a still of its stock 3D model in the team's colours
 * (`public/art/classes/<class>-<team>.webp`, see CREDITS.md there). What a
 * lobby figure shows while its model loads, and for good when the model or
 * WebGL cannot be had. Decorative: the name is said next to it.
 */
export function ClassPortrait({
	tfClass,
	team,
	className,
}: {
	tfClass: TfClass;
	team: LobbyTeam;
	className?: string;
}) {
	return (
		// biome-ignore lint/performance/noImgElement: a fixed still from public/, drawn see-through over the stage.
		<img
			alt=""
			aria-hidden="true"
			className={cn("lobby-class-portrait", className)}
			decoding="async"
			draggable={false}
			height={400}
			loading="lazy"
			src={`/art/classes/${tfClass}-${team}.webp`}
			width={320}
		/>
	);
}

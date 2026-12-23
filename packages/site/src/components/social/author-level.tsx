import { PlayerLevel } from "@/components/player/player-level";
import { CareerLevelChip } from "@/components/rebirth/career-level-chip";
import type { AuthorSummary } from "./types";

/** "read": the author came without a level, it is read by SteamID (forum). */
export type ShowLevel = boolean | "read";

/** The level beside an author's name. */
export function AuthorLevel({
	author,
	className,
	show,
}: {
	author: Pick<AuthorSummary, "level" | "name" | "rebirths" | "steamId">;
	className?: string;
	show: ShowLevel;
}) {
	if (show === "read") {
		return (
			<PlayerLevel
				className={className}
				marks={false}
				steamId={author.steamId}
				symbol={false}
			/>
		);
	}
	return show ? (
		<CareerLevelChip
			className={className}
			level={author.level}
			name={author.name}
			rebirths={author.rebirths}
			steamId={author.steamId}
		/>
	) : null;
}

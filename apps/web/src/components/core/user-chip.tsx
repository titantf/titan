import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import type { UserHit } from "@/components/core/types";
import { PlayerName } from "@/components/flair/player-name";
import { PlayerLevel, PlayerRole } from "@/components/player/player-level";
import { PlayerPicture } from "@/components/player/player-picture";
import { PlayerLink } from "@/components/social/profile-hover";

export const profileHref = (steamId: string) => `/u/${steamId}` as Route;

export function UserAvatar({
	user,
	className,
}: {
	user: Pick<UserHit, "avatar" | "name"> &
		Partial<Pick<UserHit, "flair" | "steamId">>;
	className?: string;
}) {
	return <PlayerPicture className={cn("size-7", className)} player={user} />;
}

/** Avatar, name and level, linking to the profile. Name colours only apply to valid hex values. */
export function UserChip({
	user,
	showLevel = true,
	className,
}: {
	user: UserHit;
	showLevel?: boolean;
	className?: string;
}) {
	return (
		<PlayerLink
			className={cn(
				"inline-flex min-w-0 items-center gap-2 hover:underline",
				className
			)}
			steamId={user.steamId}
		>
			<UserAvatar user={user} />
			<PlayerName
				birthday={user.birthday}
				className="truncate font-medium text-sm"
				flair={user.flair}
				nameColor={user.nameColor}
				steamId={user.steamId}
				tags={user.tags}
				title={user.title}
			>
				{user.name || user.steamId}
			</PlayerName>
			{showLevel ? (
				<PlayerLevel
					level={user.level}
					rebirths={user.rebirths}
					steamId={user.steamId}
				/>
			) : (
				<PlayerRole steamId={user.steamId} />
			)}
		</PlayerLink>
	);
}

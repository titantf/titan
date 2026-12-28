import { cn } from "@hype/ui/lib/utils";
import { PlayerName } from "@/components/flair/player-name";
import { PlayerPicture } from "@/components/player/player-picture";
import { PlayerBadges } from "@/components/player/row-badges";
import { PlayerLink } from "@/components/social/profile-hover";
import type { PublicProfile } from "./types";

export const avatarUrl = (avatar: string) =>
	avatar.startsWith("https://") ? avatar : undefined;

/**
 * A host's name as profiles and chat show it: their name tags (the titles
 * they chose) around the name in their colour and flair, then the career
 * level. Not a link: put it inside one.
 */
export function HostName({
	profile,
	className,
}: {
	profile: PublicProfile;
	className?: string;
}) {
	return (
		<>
			<PlayerName
				birthday={profile.birthday}
				className={cn("truncate font-medium text-sm", className)}
				flair={profile.flair}
				nameColor={profile.nameColor}
				steamId={profile.steamId}
				tags={profile.tags}
			>
				{profile.name || "Unknown"}
			</PlayerName>
			<PlayerBadges
				level={profile.level ?? null}
				rebirths={profile.rebirths ?? null}
				steamId={profile.steamId}
			/>
		</>
	);
}

/**
 * Avatar, with `showName` also the name (`HostName`), of a user (links to the
 * public profile). titan.tf hosts what nobody hosts.
 */
export function HostAvatar({
	profile,
	size = "sm",
	showName = false,
	className,
}: {
	profile: PublicProfile | null;
	size?: "sm" | "default" | "lg";
	showName?: boolean;
	className?: string;
}) {
	if (!profile) {
		return (
			<span className={cn("text-muted-foreground text-xs", className)}>
				titan.tf
			</span>
		);
	}
	return (
		<PlayerLink
			aria-label={showName ? undefined : profile.name || "Unknown"}
			className={cn(
				"inline-flex min-w-0 items-center gap-2 hover:underline",
				className
			)}
			steamId={profile.steamId}
		>
			<PlayerPicture
				player={{ ...profile, avatar: avatarUrl(profile.avatar) }}
				size={size}
			/>
			{showName ? <HostName profile={profile} /> : null}
		</PlayerLink>
	);
}

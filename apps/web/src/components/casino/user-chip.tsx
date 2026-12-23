import { cn } from "@hype/ui/lib/utils";
import { PlayerLevel } from "@/components/player/player-level";
import { PlayerPicture } from "@/components/player/player-picture";
import { PlayerLink } from "@/components/social/profile-hover";
import { readableColor } from "@/lib/name-color";
import type { CasinoUser } from "./types";

const HEX_AVATAR_RE = /^[a-f0-9]{40}$/i;

/** Legacy avatars were Steam avatar hashes or full URLs. */
export function avatarUrl(
	avatar: string | null | undefined
): string | undefined {
	if (!avatar) {
		return;
	}
	if (avatar.startsWith("http")) {
		return avatar;
	}
	if (HEX_AVATAR_RE.test(avatar)) {
		return `https://avatars.steamstatic.com/${avatar}_medium.jpg`;
	}
}

/** Avatar, coloured name and level, linking to the profile. */
export function UserChip({
	user,
	className,
	marks,
	size = "sm",
}: {
	user: CasinoUser | null | undefined;
	className?: string;
	/** Off in a narrow row, where the badges would push out the name. */
	marks?: false;
	size?: "sm" | "default";
}) {
	if (!user) {
		return <span className="text-muted-foreground">Unknown</span>;
	}
	const color = readableColor(user.nameColor);
	return (
		<PlayerLink
			className={cn(
				"inline-flex min-w-0 max-w-full items-center gap-2 hover:underline",
				className
			)}
			steamId={user.steamId}
		>
			<PlayerPicture
				className={size === "sm" ? "size-5" : "size-7"}
				player={{ ...user, avatar: avatarUrl(user.avatar) }}
			/>
			<span className="truncate font-medium" style={{ color }}>
				{user.name || "Unnamed"}
			</span>
			<PlayerLevel
				marks={marks ?? (size === "sm" ? "icon" : true)}
				steamId={user.steamId}
			/>
		</PlayerLink>
	);
}

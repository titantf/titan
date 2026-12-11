import { Avatar, AvatarImage } from "@hype/ui/components/avatar";
import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import Link from "next/link";
import { PlayerAvatar } from "@/components/flair/player-avatar";
import { PlayerName } from "@/components/flair/player-name";
import { SantaHat } from "@/components/seasonal/santa-hat";
import { smallAvatar } from "@/lib/avatar";
import { ClassAvatarFallback } from "./class-avatar";
import type { UserHit } from "./types";

export const profileHref = (steamId: string) => `/u/${steamId}` as Route;

export function UserAvatar({
	user,
	className,
}: {
	user: Pick<UserHit, "avatar" | "name"> &
		Partial<Pick<UserHit, "flair" | "steamId">>;
	className?: string;
}) {
	return (
		<PlayerAvatar flair={user.flair} steamId={user.steamId}>
			<Avatar className={cn("size-7", className)}>
				<AvatarImage alt="" src={smallAvatar(user.avatar)} />
				<ClassAvatarFallback seed={user.name} />
				<SantaHat />
			</Avatar>
		</PlayerAvatar>
	);
}

/** Avatar + name (+ level) linking to the profile. Name colours only apply to valid hex values. */
export function UserChip({
	user,
	showLevel = false,
	className,
}: {
	user: UserHit;
	showLevel?: boolean;
	className?: string;
}) {
	return (
		<Link
			className={cn(
				"inline-flex min-w-0 items-center gap-2 hover:underline",
				className
			)}
			href={profileHref(user.steamId)}
			prefetch={false}
		>
			<UserAvatar user={user} />
			<PlayerName
				birthday={user.birthday}
				className="truncate font-medium text-sm"
				flair={user.flair}
				nameColor={user.nameColor}
				steamId={user.steamId}
				tags={user.tags}
			>
				{user.name || user.steamId}
			</PlayerName>
			{showLevel ? (
				<span className="shrink-0 font-mono text-muted-foreground text-xs">
					Lvl {user.level}
				</span>
			) : null}
		</Link>
	);
}

import { Avatar, AvatarImage } from "@hype/ui/components/avatar";
import { cn } from "@hype/ui/lib/utils";
import { ClassAvatarFallback } from "@/components/core/class-avatar";
import { PlayerLink } from "@/components/social/profile-hover";
import { smallAvatar } from "@/lib/avatar";
import type { PublicProfile } from "./types";

const HEX_COLOR_RE = /^[0-9a-f]{3,8}$/i;

export const avatarUrl = (avatar: string) =>
	avatar.startsWith("https://") ? avatar : undefined;

/** Avatar + optional name of a user (links to the public profile). */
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
				System
			</span>
		);
	}
	const color = HEX_COLOR_RE.test(profile.nameColor)
		? `#${profile.nameColor}`
		: undefined;
	return (
		<PlayerLink
			className={cn(
				"inline-flex min-w-0 items-center gap-2 hover:underline",
				className
			)}
			steamId={profile.steamId}
		>
			<Avatar size={size}>
				<AvatarImage alt="" src={smallAvatar(avatarUrl(profile.avatar))} />
				<ClassAvatarFallback seed={profile.name} />
			</Avatar>
			{showName ? (
				<span className="truncate font-medium text-sm" style={{ color }}>
					{profile.name || "Unknown"}
				</span>
			) : null}
		</PlayerLink>
	);
}

import { Avatar, AvatarImage } from "@hype/ui/components/avatar";
import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import Link from "next/link";
import { ClassAvatarFallback } from "@/components/core/class-avatar";
import { smallAvatar } from "@/lib/avatar";
import { readableColor } from "@/lib/name-color";
import type { CasinoUser } from "./types";

const HEX_AVATAR_RE = /^[a-f0-9]{40}$/iu;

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

/** Avatar + coloured name linking to the profile. */
export function UserChip({
	user,
	className,
	size = "sm",
}: {
	user: CasinoUser | null | undefined;
	className?: string;
	size?: "sm" | "default";
}) {
	if (!user) {
		return <span className="text-muted-foreground">Unknown</span>;
	}
	const color = readableColor(user.nameColor);
	return (
		<Link
			className={cn(
				"inline-flex min-w-0 items-center gap-2 hover:underline",
				className
			)}
			href={`/profiles/${user.steamId}` as Route}
			prefetch={false}
		>
			<Avatar className={size === "sm" ? "size-5" : "size-7"}>
				<AvatarImage alt="" src={smallAvatar(avatarUrl(user.avatar))} />
				<ClassAvatarFallback seed={user.name} />
			</Avatar>
			<span className="truncate font-medium" style={{ color }}>
				{user.name || "Unnamed"}
			</span>
		</Link>
	);
}

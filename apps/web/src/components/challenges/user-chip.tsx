import { Avatar, AvatarImage } from "@hype/ui/components/avatar";
import type { Route } from "next";
import Link from "next/link";
import { ClassAvatarFallback } from "@/components/core/class-avatar";
import { smallAvatar } from "@/lib/avatar";
import type { UserView } from "./types";

const HEX_COLOR = /^[0-9a-f]{6}$/iu;

/** Avatar + name linking to the public profile. */
export function UserChip({
	user,
	prefix,
}: {
	prefix?: string;
	user: UserView | null;
}) {
	if (!user) {
		return <span className="text-muted-foreground">Unknown player</span>;
	}
	const color = HEX_COLOR.test(user.nameColor)
		? `#${user.nameColor}`
		: undefined;
	return (
		<Link
			className="inline-flex min-w-0 items-center gap-2 hover:underline"
			href={`/u/${user.steamId}` as Route}
			prefetch={false}
		>
			<Avatar className="size-6">
				<AvatarImage alt="" src={smallAvatar(user.avatar)} />
				<ClassAvatarFallback seed={user.name} />
			</Avatar>
			{prefix ? (
				<span className="text-muted-foreground text-xs">{prefix}</span>
			) : null}
			<span className="truncate" style={color ? { color } : undefined}>
				{user.name || "Player"}
			</span>
		</Link>
	);
}

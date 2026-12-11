import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import Link from "next/link";
import { formatDate } from "@/lib/format";
import { Panel, PlayerFace } from "../parts";
import type { HqMember } from "../types";
import { RANK_NAMES } from "../words";

/**
 * The guild's members as the guild core knows them: face, name, rank and
 * the day each one joined, in the order the API sends them. Drawn while the
 * guild weekly system has sent no week for the members.
 */
export function MemberRoster({
	className,
	members,
	viewerId,
}: {
	className?: string;
	members: HqMember[];
	viewerId: string | undefined;
}) {
	return (
		<Panel className={className} id="members" title="Members">
			<ul className="grid gap-x-4 gap-y-0.5 md:grid-cols-2 xl:grid-cols-3">
				{members.map((member) => (
					<li
						className={cn(
							"flex min-w-0 items-center gap-2.5 rounded-lg px-2 py-1.5",
							member.player.userId === viewerId && "bg-tint-strong"
						)}
						key={member.player.userId}
					>
						<PlayerFace player={member.player} />
						<span className="min-w-0 flex-1">
							<Link
								className="block truncate font-medium text-sm hover:underline"
								href={`/u/${member.player.steamId}` as Route}
								prefetch={false}
							>
								{member.player.name}
								{member.player.userId === viewerId ? (
									<span className="text-muted-foreground"> (you)</span>
								) : null}
							</Link>
							<span className="block truncate text-muted-foreground text-xs">
								{RANK_NAMES[member.rank]} · Joined{" "}
								<time dateTime={member.joinedAt}>
									{formatDate(member.joinedAt)}
								</time>
							</span>
						</span>
					</li>
				))}
			</ul>
		</Panel>
	);
}

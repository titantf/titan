import type { ReactNode } from "react";

import { PlayerPicture } from "@/components/player/player-picture";
import { PlayerLink } from "@/components/social/profile-hover";
import { countLabel } from "@/lib/format";

import { avatarUrl, HostAvatar } from "./host-avatar";
import type { PublicProfile } from "./types";

/** A row of overlapping faces, each cut out of the page by a ring of its fill. */
export function FaceStack({
	people,
	max = 8,
}: {
	people: PublicProfile[];
	max?: number;
}) {
	if (people.length === 0) {
		return null;
	}
	return (
		<ul className="flex flex-wrap items-center pl-1.5">
			{people.slice(0, max).map((p) => (
				<li className="-ml-1.5 rounded-full bg-background p-0.5" key={p.userId}>
					<PlayerLink
						aria-label={p.name}
						className="block rounded-full"
						steamId={p.steamId}
					>
						<PlayerPicture player={{ ...p, avatar: avatarUrl(p.avatar) }} />
					</PlayerLink>
				</li>
			))}
		</ul>
	);
}

/** A block of the people column: a small heading, then its faces or names. */
function PeopleBlock({
	title,
	children,
}: {
	title: string;
	children: ReactNode;
}) {
	return (
		<section className="space-y-2">
			<h2 className="font-medium text-muted-foreground text-xs uppercase tracking-wide">
				{title}
			</h2>
			{children}
		</section>
	);
}

/**
 * Who is behind the event and who is coming: its hosts, the Going faces and
 * count, and after the event the players who finished its pack.
 */
export function EventPeople({
	host,
	coHosts,
	going,
	goingCount,
	interested,
	ended,
	finishers,
	finished,
}: {
	host: PublicProfile | null;
	coHosts: PublicProfile[];
	/** Null when the event takes no registrations. */
	going: PublicProfile[] | null;
	goingCount: number;
	interested: number;
	ended: boolean;
	finishers: PublicProfile[];
	finished: number;
}) {
	return (
		<div className="space-y-5">
			<PeopleBlock title="Hosted by">
				<ul className="space-y-2">
					<li className="flex min-w-0">
						{host ? (
							<HostAvatar profile={host} showName size="default" />
						) : (
							<p className="font-medium text-sm">titan.tf</p>
						)}
					</li>
					{coHosts.map((p) => (
						<li className="flex min-w-0" key={p.userId}>
							<HostAvatar profile={p} showName size="default" />
						</li>
					))}
				</ul>
			</PeopleBlock>
			{going && goingCount + interested > 0 ? (
				<PeopleBlock
					title={
						ended
							? `${countLabel(goingCount, "player")} went`
							: `${goingCount} going`
					}
				>
					<FaceStack people={going} />
					{interested > 0 ? (
						<p className="text-muted-foreground text-xs">
							{interested} more interested
						</p>
					) : null}
				</PeopleBlock>
			) : null}
			{finished > 0 ? (
				<PeopleBlock
					title={`${countLabel(finished, "player")} finished the pack`}
				>
					<FaceStack people={finishers} />
				</PeopleBlock>
			) : null}
		</div>
	);
}

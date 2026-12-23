import type { Person } from "@hype/contracts/support";
import { Badge } from "@hype/ui/components/badge";
import { cn } from "@hype/ui/lib/utils";
import type { ReactNode } from "react";
import { staffPlayerHref } from "@/components/admin/kit/person";
import { PlayerRole } from "@/components/player/player-level";
import { PlayerPicture } from "@/components/player/player-picture";
import { CareerLevelChip } from "@/components/rebirth/career-level-chip";
import { PlayerLink } from "@/components/social/profile-hover";

const COLOR = /^[0-9a-f]{3,8}$/i;

export function PersonAvatar({
	person,
	className,
}: {
	person: Pick<Person, "avatar" | "name"> & Partial<Pick<Person, "steamId">>;
	className?: string;
}) {
	return <PlayerPicture className={cn("size-8", className)} player={person} />;
}

/**
 * A small face and name in a staff table (ticket owner, invoice owner,
 * assignee). With a SteamID both open the player's profile card, as in the
 * other staff lists (admin/kit/person.tsx, #1071): on hover or keyboard
 * focus, and on a phone a tap on the face opens it as a bottom sheet; the
 * name goes to the player's staff page.
 */
export function StaffPersonLine({
	person,
	children,
}: {
	person: Pick<Person, "avatar" | "id" | "name"> &
		Partial<Pick<Person, "steamId">>;
	/** The name, as the table shows it (highlighted search words). */
	children: ReactNode;
}) {
	const avatar = <PersonAvatar className="size-5" person={person} />;
	if (!person.steamId) {
		return (
			<div className="flex items-center gap-2">
				{avatar}
				<span className="truncate text-xs">{children}</span>
			</div>
		);
	}
	const href = staffPlayerHref(person.id);
	return (
		<div className="flex items-center gap-2">
			<PlayerLink
				aria-hidden="true"
				className="shrink-0 rounded-full"
				href={href}
				steamId={person.steamId}
				tabIndex={-1}
				tapOpensCard
			>
				{avatar}
			</PlayerLink>
			<PlayerLink
				className="min-w-0 truncate text-xs hover:underline"
				href={href}
				steamId={person.steamId}
			>
				{children}
			</PlayerLink>
		</div>
	);
}

/** Avatar + name (legacy name colour) + level / staff badge. */
export function PersonChip({
	person,
	staff,
	meta,
}: {
	person: Person;
	staff?: boolean;
	meta?: ReactNode;
}) {
	const color = COLOR.test(person.nameColor)
		? `#${person.nameColor}`
		: undefined;
	return (
		<div className="flex min-w-0 items-center gap-2.5">
			<PersonAvatar person={person} />
			<div className="min-w-0 leading-tight">
				<div className="flex items-center gap-1.5">
					<span className="truncate font-medium text-sm" style={{ color }}>
						{person.name}
					</span>
					<PlayerRole steamId={person.steamId} />
					{staff ? (
						<Badge className="h-4 px-1 text-[10px]" variant="secondary">
							Staff
						</Badge>
					) : null}
				</div>
				<div className="flex items-center gap-1 text-muted-foreground text-xs">
					<CareerLevelChip level={person.level} rebirths={person.rebirths} />
					{meta ? <span>· {meta}</span> : null}
				</div>
			</div>
		</div>
	);
}

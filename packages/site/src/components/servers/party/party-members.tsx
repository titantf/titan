"use client";

import type { Party, PartyMember, PartyPerson } from "@hype/contracts/party";
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import {
	CheckIcon,
	CrownIcon,
	EllipsisIcon,
	MoonIcon,
	PlusIcon,
	XIcon,
} from "lucide-react";
import { lazy, useState } from "react";

import { preloadChunk } from "@/components/core/lazy-dialog";
import { LazyMenu } from "@/components/core/lazy-menu";
import { PlayerPicture } from "@/components/player/player-picture";
import { PlayerBadges } from "@/components/player/row-badges";
import { PlayerLink } from "@/components/social/profile-hover";
import { useServerNow } from "@/hooks/use-server-now";

import { type MemberLook, memberLine, openTiles } from "./party-model";
import { useAnswerRequest } from "./use-party";

/** Requests that show before "3 more". */
const REQUESTS_SHOWN = 2;

/** Tiles on the page, plain rows in the window over it. */
export type PartyLook = "rows" | "tiles";

const PLACE: Record<PartyLook, string> = {
	rows: "h-13 gap-3 rounded-xl px-1",
	tiles: "h-15 gap-3 rounded-2xl bg-tint px-2.5",
};

const STATE: Record<
	MemberLook,
	{ className: string; Icon?: typeof CheckIcon }
> = {
	away: { className: "text-muted-foreground", Icon: MoonIcon },
	ready: { className: "text-success", Icon: CheckIcon },
	waiting: { className: "text-muted-foreground" },
};

function Request({ person }: { person: PartyPerson }) {
	const answer = useAnswerRequest();
	const { name, steamId } = person;
	return (
		<li className="flex min-h-13 items-center gap-3 rounded-2xl bg-brand/14 py-1.5 pr-2 pl-2.5">
			<PlayerPicture className="size-8" player={person} />
			<p className="min-w-0 flex-1 truncate text-sm">
				<PlayerLink className="font-semibold hover:underline" steamId={steamId}>
					{name}
				</PlayerLink>{" "}
				asks to join
			</p>
			<Button
				busy={answer.isPending}
				className="bg-brand text-brand-foreground hover:bg-brand/90"
				onClick={() => answer.mutate({ accept: true, steamId })}
				size="sm"
			>
				Let in
			</Button>
			<Button
				aria-label={`Turn ${name} down`}
				className="rounded-full"
				disabled={answer.isPending}
				onClick={() => answer.mutate({ accept: false, steamId })}
				size="icon-sm"
				variant="ghost"
			>
				<XIcon />
			</Button>
		</li>
	);
}

/** Who asks to join, for the leader. */
export function PartyRequests({ requests }: Pick<Party, "requests">) {
	const [all, setAll] = useState(false);
	if (requests.length === 0) {
		return null;
	}
	const shown = all ? requests : requests.slice(0, REQUESTS_SHOWN);
	const more = requests.length - shown.length;
	return (
		<div className="space-y-2">
			<ul aria-label="Players who ask to join" className="space-y-2">
				{shown.map((person) => (
					<Request key={person.steamId} person={person} />
				))}
			</ul>
			{more > 0 ? (
				<Button onClick={() => setAll(true)} size="sm" variant="ghost">
					{more} more
				</Button>
			) : null}
		</div>
	);
}

const loadMenu = () => import("./party-member-menu");
const MemberActions = lazy(loadMenu);
const preloadMenu = preloadChunk(loadMenu);

/** What the leader can do with a member. */
function MemberMenu({ name, steamId }: { name: string; steamId: string }) {
	const trigger = (
		<Button aria-label={`More for ${name}`} size="icon-sm" variant="ghost">
			<EllipsisIcon />
		</Button>
	);
	return (
		<LazyMenu
			popup={<MemberActions name={name} steamId={steamId} trigger={trigger} />}
			preload={preloadMenu}
			trigger={trigger}
		/>
	);
}

function Member({
	look,
	manage,
	member,
	you,
}: {
	look: PartyLook;
	/** The viewer leads the party, and this is somebody else. */
	manage: boolean;
	member: PartyMember;
	you: boolean;
}) {
	const line = memberLine(member, useServerNow());
	const { className, Icon } = STATE[line.look];
	return (
		<li className={cn("flex items-center", PLACE[look])}>
			<PlayerLink
				className="flex min-w-0 flex-1 items-center gap-3"
				steamId={member.steamId}
			>
				<PlayerPicture
					className={cn("size-10", member.awaySince !== null && "opacity-45")}
					player={member}
				/>
				<span className="min-w-0">
					<span className="flex items-center gap-1.5 font-semibold text-sm">
						<span className="min-w-0 truncate">{member.name}</span>
						{member.leader ? (
							<CrownIcon
								aria-hidden="true"
								className="size-3.5 shrink-0 text-warning"
							/>
						) : null}
						{you ? (
							<span className="font-normal text-muted-foreground text-xs">
								you
							</span>
						) : null}
						<PlayerBadges steamId={member.steamId} />
					</span>
					<span
						className={cn(
							"mt-0.5 flex items-center gap-1 text-xs tabular-nums",
							className
						)}
					>
						{Icon ? <Icon aria-hidden="true" className="size-3.5" /> : null}
						{line.text}
					</span>
				</span>
			</PlayerLink>
			{manage ? (
				<MemberMenu name={member.name} steamId={member.steamId} />
			) : null}
		</li>
	);
}

/** Everybody in the party, then the places that are open. */
export function PartyMembers({
	className,
	look,
	onInvite,
	party,
	steamId,
}: {
	className?: string;
	look: PartyLook;
	onInvite: () => void;
	party: Party;
	/** The viewer. */
	steamId: string | null;
}) {
	return (
		<ul aria-label="Party members" className={className}>
			{party.members.map((member) => (
				<Member
					key={member.steamId}
					look={look}
					manage={party.leading && member.steamId !== steamId}
					member={member}
					you={member.steamId === steamId}
				/>
			))}
			{openTiles(party).map((place) => (
				<li key={place}>
					<button
						className={cn(
							"flex w-full items-center text-left outline-none transition-colors hover:bg-tint-strong focus-visible:ring-2 focus-visible:ring-ring",
							PLACE[look]
						)}
						onClick={onInvite}
						type="button"
					>
						<span
							aria-hidden="true"
							className="grid size-10 shrink-0 place-items-center rounded-full bg-foreground/8 text-muted-foreground"
						>
							<PlusIcon className="size-5" />
						</span>
						<span>
							<span className="block font-semibold text-sm">Open place</span>
							<span className="mt-0.5 block text-muted-foreground text-xs">
								Invite a player
							</span>
						</span>
					</button>
				</li>
			))}
		</ul>
	);
}

"use client";

import { interestedKey } from "@hype/contracts/interested-limits";
import type { Party } from "@hype/contracts/party";
import type { ServerQueueState } from "@hype/contracts/server-queue";
import { Spinner } from "@hype/ui/components/spinner";
import { CircleCheckIcon, LogOutIcon, UsersIcon } from "lucide-react";
import { usePathname } from "next/navigation";
import { leaderOf, readiness } from "@/components/servers/party/party-model";
import {
	useParty,
	usePartySettings,
} from "@/components/servers/party/use-party";
import {
	isQueued,
	queueServerIds,
	searchLines,
} from "@/components/servers/queue/queue-model";
import {
	useJoinQueue,
	useLeaveQueue,
	useServerQueue,
} from "@/components/servers/queue/use-queue";
import { SignInLink } from "@/components/site/sign-in-link";
import { useMe } from "@/hooks/use-me";
import { useServerNow } from "@/hooks/use-server-now";
import type { Playlist } from "../playlists/playlist-model";
import "@/servers-list.css";

const LOOK = "lobby-secondary mt-2 w-full justify-center";
const NOTE = "mt-2 text-center text-sm opacity-85";

/** Searching, then Match found. The queue's own bar says it out loud. */
function SearchState({ state }: { state: ServerQueueState }) {
	const { found, line, title } = searchLines(state, useServerNow());
	return (
		<div className="playlist-search" data-found={found ? "" : undefined}>
			{found ? (
				<CircleCheckIcon aria-hidden="true" className="size-6 shrink-0" />
			) : (
				<Spinner className="size-6 shrink-0" />
			)}
			<div className="min-w-0">
				<p className="font-semibold tabular-nums">{title}</p>
				<p className="text-sm opacity-85">{line}</p>
			</div>
		</div>
	);
}

const targetOf = (playlist: Playlist) =>
	interestedKey({ kind: "mode", playlist: playlist.key });

/** The leader of a party makes this playlist what the party plays. */
function PickForParty({ playlist }: { playlist: Playlist }) {
	const settings = usePartySettings();
	return (
		<button
			className={LOOK}
			disabled={settings.isPending}
			onClick={() => settings.mutate({ target: targetOf(playlist) })}
			type="button"
		>
			{settings.isPending ? (
				<Spinner />
			) : (
				<UsersIcon aria-hidden="true" className="size-4" />
			)}
			Pick for your party
		</button>
	);
}

/** Queues the player, and with them the party they lead (#2202). */
function JoinQueue({
	party,
	playlist,
}: {
	party: Party | null;
	playlist: Playlist;
}) {
	const join = useJoinQueue();
	const late = party ? readiness(party).waitingFor : [];
	return (
		<>
			<button
				className={LOOK}
				disabled={join.isPending || late.length > 0}
				onClick={() =>
					join.mutate({
						serverIds: queueServerIds(playlist.rows),
						target: targetOf(playlist),
						title: playlist.name,
					})
				}
				type="button"
			>
				{join.isPending ? (
					<Spinner />
				) : (
					<UsersIcon aria-hidden="true" className="size-4" />
				)}
				{party ? "Queue with your party" : "Join queue"}
			</button>
			{late.length > 0 ? (
				<p className={NOTE}>Waiting for {late.join(", ")} to be ready.</p>
			) : null}
		</>
	);
}

/**
 * Under PLAY on the playlist's card: wait until enough players want this
 * playlist, then connect together (#510). In the queue for it already, it says
 * how the search goes and the same button leaves; signed out it is the Steam
 * sign-in link. In a party its leader picks and starts, for all of them.
 */
export function QueueButton({ playlist }: { playlist: Playlist }) {
	const pathname = usePathname();
	const { data: me } = useMe();
	const { data: queue } = useServerQueue({ ask: Boolean(me) });
	const leave = useLeaveQueue();
	const mine = useParty().data?.party ?? null;
	const party = mine && mine.members.length > 1 ? mine : null;
	const follows = party !== null && !party.leading;
	if (!me) {
		return (
			<SignInLink callbackURL={pathname || "/servers"} className={LOOK}>
				<UsersIcon aria-hidden="true" className="size-4" />
				Sign in to queue
			</SignInLink>
		);
	}
	if (isQueued(queue) && queue?.title === playlist.name) {
		return follows && !queue.mayLeave ? (
			<SearchState state={queue} />
		) : (
			<>
				<SearchState state={queue} />
				<button
					className={LOOK}
					disabled={leave.isPending}
					onClick={() => leave.mutate()}
					type="button"
				>
					{leave.isPending ? (
						<Spinner />
					) : (
						<LogOutIcon aria-hidden="true" className="size-4" />
					)}
					Leave queue
				</button>
			</>
		);
	}
	if (follows) {
		return (
			<p className={NOTE}>{leaderOf(party)} picks what your party plays.</p>
		);
	}
	return party && party.target !== targetOf(playlist) ? (
		<PickForParty playlist={playlist} />
	) : (
		<JoinQueue party={party} playlist={playlist} />
	);
}

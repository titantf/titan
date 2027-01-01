"use client";

import type { GuildDetail } from "@hype/contracts/guilds";
import { Button } from "@hype/ui/components/button";
import { useQuery } from "@tanstack/react-query";

import { useMyGuild } from "@/hooks/use-my-guild";
import { api } from "@/lib/api-client";

import { useGuildAction } from "./use-guild-action";
import { useJoinGuild } from "./use-join-guild";

/** The guild of a notification, from its link (/guilds/TAG). */
const GUILD_HREF_RE = /^\/guilds\/([A-Za-z0-9]{2,5})$/u;

interface GuildNotice {
	actor?: { steamId: string | null } | null;
	href: string | null;
	type: string;
}

function AnswerButtons({
	busy,
	onAccept,
	onDecline,
}: {
	busy: boolean;
	onAccept: () => void;
	onDecline: () => void;
}) {
	return (
		// Above the row's own full-size link.
		<div className="pointer-events-auto relative z-10 mt-2 flex w-fit gap-2">
			<Button busy={busy} onClick={onAccept} size="sm">
				Accept
			</Button>
			<Button busy={busy} onClick={onDecline} size="sm" variant="outline">
				Decline
			</Button>
		</div>
	);
}

function InviteAnswer({
	onAnswered,
	path,
	tag,
}: {
	onAnswered: () => void;
	path: string;
	tag: string;
}) {
	const { data } = useMyGuild();
	const accept = useJoinGuild(tag);
	const decline = useGuildAction(() => api.delete(`${path}/pending`), {
		onDone: onAnswered,
		success: "Invite declined.",
	});
	// Answered, withdrawn or lapsed: the row is plain history.
	if (!data?.invites.some((i) => i.guild.tag === tag)) {
		return null;
	}
	return (
		<AnswerButtons
			busy={accept.isPending || decline.isPending}
			onAccept={() =>
				accept.mutate(undefined, { onSuccess: () => onAnswered() })
			}
			onDecline={() => decline.mutate()}
		/>
	);
}

/** A player who asked to join; only officers and the owner see the requests. */
function RequestAnswer({
	onAnswered,
	path,
	steamId,
	tag,
}: {
	onAnswered: () => void;
	path: string;
	steamId: string;
	tag: string;
}) {
	const { data } = useQuery({
		queryFn: () => api.get<GuildDetail>(path),
		queryKey: ["guilds", "detail", tag],
		staleTime: 60_000,
	});
	const accept = useGuildAction(
		(userId: string) => api.post(`${path}/requests/${userId}/accept`),
		{ onDone: onAnswered, success: "Request accepted." }
	);
	const decline = useGuildAction(
		(userId: string) => api.post(`${path}/requests/${userId}/decline`),
		{ onDone: onAnswered, success: "Request declined." }
	);
	const player = data?.pending?.requests.find(
		(request) => request.player.steamId === steamId
	)?.player;
	// Answered by anyone, taken back or lapsed: the row is plain history.
	return player ? (
		<AnswerButtons
			busy={accept.isPending || decline.isPending}
			onAccept={() => accept.mutate(player.userId)}
			onDecline={() => decline.mutate(player.userId)}
		/>
	) : null;
}

/**
 * Accept and Decline right on the notification of a guild invite, or of a
 * player who asks to join (#2030), while it is still open. Nothing for any
 * other notification.
 */
export function GuildNoticeAnswer({
	notice: { actor, href, type },
	onAnswered,
}: {
	notice: GuildNotice;
	onAnswered: () => void;
}) {
	const tag = GUILD_HREF_RE.exec(href ?? "")?.[1];
	if (!tag) {
		return null;
	}
	const path = `/api/guilds/${encodeURIComponent(tag)}`;
	if (type === "guild.invite") {
		return <InviteAnswer onAnswered={onAnswered} path={path} tag={tag} />;
	}
	return type === "guild.request" && actor?.steamId ? (
		<RequestAnswer
			onAnswered={onAnswered}
			path={path}
			steamId={actor.steamId}
			tag={tag}
		/>
	) : null;
}

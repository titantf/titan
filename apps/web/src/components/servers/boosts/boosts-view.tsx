"use client";

import type {
	BoostedServer,
	MyServerBoosts,
	PlacedServerBoost,
	ServerBoostList,
} from "@hype/contracts/server-boosts-rules";
import { Badge } from "@hype/ui/components/badge";
import { Button } from "@hype/ui/components/button";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronsUpIcon, XIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";

import { ReasonDialog } from "@/components/core/reason-dialog";
import { errorMessage } from "@/components/core/use-settings";
import { MapPicture } from "@/components/servers/map-picture";
import { RelativeTime } from "@/components/site/relative-time";
import { useServerNow } from "@/hooks/use-server-now";
import { api } from "@/lib/api-client";
import { livePoll } from "@/lib/query-policy";
import { toast } from "@/lib/toast";
import { regionName } from "../utils";
import { Booster } from "./boost-badge";
import {
	BOOST_RULE,
	boosterName,
	boostXp,
	leftUntil,
	MY_BOOSTS_KEY,
	SERVER_BOOSTS_KEY,
} from "./boosts-model";
import { MyBoosts, SignedOutBoosts } from "./my-boosts";
import { ServerLevel } from "./server-level";

const LIST_KEY = [...SERVER_BOOSTS_KEY, "list"] as const;
const POLL_MS = 60_000;

/** The list without one boost; its server's level comes with the next load. */
const withoutBoost = (list: ServerBoostList, id: string): ServerBoostList => ({
	...list,
	servers: list.servers.map((server) => ({
		...server,
		boosts: server.boosts.filter((boost) => boost.id !== id),
	})),
});

/** Staff take one boost off; the reason goes into the staff log. */
function StaffRemove({
	boost,
	server,
}: {
	boost: PlacedServerBoost;
	server: BoostedServer;
}) {
	const queryClient = useQueryClient();
	const name = boosterName(boost.player);
	const remove = useMutation({
		mutationFn: (reason: string) =>
			api.post<{ ok: true }>(`/api/servers/boosts/${boost.id}/remove`, {
				reason,
				serverId: server.serverId,
			}),
		onError: (error) => toast.error(errorMessage(error)),
		onSettled: () => {
			queryClient.invalidateQueries({ queryKey: SERVER_BOOSTS_KEY });
		},
		onSuccess: () => {
			queryClient.setQueryData<ServerBoostList>(
				LIST_KEY,
				(list) => list && withoutBoost(list, boost.id)
			);
			toast.success("Boost removed");
		},
	});
	return (
		<ReasonDialog
			confirmLabel="Remove boost"
			description={`This takes the boost of ${name} off ${server.name}. The player sees the reason, and it is kept in the staff log.`}
			destructive
			onConfirm={(reason) => remove.mutateAsync(reason)}
			title="Remove this boost?"
			trigger={
				<Button
					aria-label={`Remove the boost of ${name}`}
					busy={remove.isPending}
					className="pointer-coarse:size-11"
					size="icon-sm"
					variant="ghost"
				/>
			}
		>
			<XIcon />
		</ReasonDialog>
	);
}

function ServerItem({
	now,
	server,
	staff,
	statusKnown,
}: {
	now: number;
	server: BoostedServer;
	staff: boolean;
	statusKnown: boolean;
}) {
	const down = statusKnown ? "Offline" : "Status unknown";
	const left = leftUntil(server.xpEndsAt, now);
	return (
		<li className="overflow-hidden rounded-2xl bg-card">
			<div className="flex items-center gap-3 p-4">
				<MapPicture
					className="aspect-video w-20 shrink-0 rounded-lg"
					height={45}
					map={server.map}
					width={80}
				/>
				<div className="min-w-0 flex-1 space-y-1">
					<Link
						className="block truncate font-semibold hover:underline"
						href={`/servers/${server.serverId}` as Route}
					>
						{server.name}
					</Link>
					<div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-muted-foreground text-xs">
						<Badge
							className={left ? "bg-brand/20 text-foreground" : undefined}
							variant="secondary"
						>
							<ChevronsUpIcon aria-hidden="true" />
							<span suppressHydrationWarning>
								{left
									? `${boostXp(server.level, server.mode)}, ${left} left`
									: "Extra XP is over"}
							</span>
						</Badge>
						{/* One part: beside the boost, or both on the line under it. */}
						<span className="flex min-w-0 flex-wrap gap-x-2">
							<span>{regionName(server.region)}</span>
							<span className="tabular-nums">
								{server.players === null
									? down
									: `${server.players} of ${server.slots} playing`}
							</span>
						</span>
					</div>
				</div>
			</div>
			<div className="px-4 pb-4">
				<ServerLevel
					boosts={server.boosts.length}
					level={server.level}
					mode={server.mode}
				/>
			</div>
			<ul className="space-y-1 bg-tint px-4 py-3">
				{server.boosts.map((boost) => (
					<li className="flex min-h-9 items-center gap-2" key={boost.id}>
						<Booster className="flex-1" player={boost.player} />
						<RelativeTime
							className="shrink-0 text-muted-foreground text-xs"
							date={boost.placedAt}
							past
							withTitle
						/>
						{staff ? <StaffRemove boost={boost} server={server} /> : null}
					</li>
				))}
			</ul>
		</li>
	);
}

/**
 * The Boosts page (#429): your own two boosts (or the way to them), then every
 * boosted server with its level and who boosts it. Staff can take a boost off
 * here.
 */
export function BoostsView({
	initial,
	mine: firstMine,
	picked,
	staff,
}: {
	initial: ServerBoostList;
	/** Null: signed out. */
	mine: MyServerBoosts | null;
	/** The server a "Boost this server" link asked for. */
	picked: string | null;
	staff: boolean;
}) {
	const now = useServerNow(30_000);
	const { data } = useQuery({
		initialData: initial,
		queryFn: () => api.get<ServerBoostList>("/api/servers/boosts"),
		queryKey: LIST_KEY,
		refetchInterval: livePoll(POLL_MS),
	});
	const { data: mine } = useQuery({
		enabled: firstMine !== null,
		initialData: firstMine ?? undefined,
		queryFn: () => api.get<MyServerBoosts>("/api/servers/boosts/me"),
		queryKey: MY_BOOSTS_KEY,
		refetchInterval: livePoll(POLL_MS),
	});
	return (
		<div className="space-y-8">
			{mine ? (
				<MyBoosts mine={mine} picked={picked} />
			) : (
				<SignedOutBoosts picked={picked} />
			)}
			<section aria-labelledby="boosted-title" className="space-y-3">
				<div className="space-y-1">
					<h2
						className="font-display font-extrabold text-2xl uppercase"
						id="boosted-title"
					>
						Boosted servers
					</h2>
					<p className="max-w-prose text-muted-foreground text-sm">
						{BOOST_RULE}
					</p>
				</div>
				{data.servers.length > 0 ? (
					<ul className="grid items-start gap-3 md:grid-cols-2">
						{data.servers.map((server) => (
							<ServerItem
								key={server.serverId}
								now={now}
								server={server}
								staff={staff}
								statusKnown={data.statusKnown !== false}
							/>
						))}
					</ul>
				) : (
					<Empty className="bg-tint">
						<EmptyHeader>
							<EmptyTitle>No boosted servers right now</EmptyTitle>
							<EmptyDescription>
								A server shows here as soon as a Titan+ member boosts it.
							</EmptyDescription>
						</EmptyHeader>
					</Empty>
				)}
			</section>
		</div>
	);
}

"use client";

import type { LfgPartiesResponse, LfgParty } from "@hype/contracts/chat";
import { Button } from "@hype/ui/components/button";
import { Skeleton } from "@hype/ui/components/skeleton";
import { useQuery } from "@tanstack/react-query";
import { MicIcon, PlusIcon } from "lucide-react";
import Link from "next/link";

import { AuthorAvatar, LevelPill } from "@/components/chat/author";
import { PartyJoin } from "@/components/chat/party-join";
import { api } from "@/lib/api-client";
import { countLabel } from "@/lib/format";

/** Parties the Play page shows; the rest are on the full board. */
const SHOWN = 6;

function PartyRow({ party }: { party: LfgParty }) {
	return (
		<li className="flex items-center gap-3 rounded-xl bg-card px-3 py-2.5">
			<AuthorAvatar author={party.leader} size="sm" />
			<div className="min-w-0 flex-1">
				<p className="truncate font-medium text-sm">{party.title}</p>
				<p className="flex items-center gap-1.5 text-muted-foreground text-xs">
					<span className="truncate">{party.leader.name}</span>
					<LevelPill author={party.leader} />
					<span className="shrink-0">
						· {countLabel(party.players, "player")}
					</span>
					{party.voice ? (
						<MicIcon aria-label="Voice chat" className="size-3.5 shrink-0" />
					) : null}
				</p>
			</div>
			<PartyJoin party={party} />
		</li>
	);
}

/**
 * Parties on the Play page, under the server list: the newest groups looking
 * for players (join one by adding its leader on Steam, invite players to your
 * own) and a button to start one. The full board, with search and
 * filters, is /servers/parties.
 */
export function PartiesSection() {
	const { data, isPending, isError } = useQuery({
		queryFn: () =>
			api.get<LfgPartiesResponse>("/api/chat/lfg", { limit: SHOWN }),
		queryKey: ["lfg", "newest", SHOWN],
		retry: false,
	});
	const parties = data?.items ?? [];
	const total = data?.total ?? parties.length;
	return (
		<section aria-labelledby="parties-title" className="space-y-3">
			<div className="flex flex-wrap items-center justify-between gap-3">
				<div className="flex items-baseline gap-3">
					<h2
						className="font-display font-extrabold text-2xl uppercase"
						id="parties-title"
					>
						Parties
					</h2>
					{total > 0 ? (
						<Link
							className="font-medium text-muted-foreground text-sm hover:text-foreground hover:underline"
							href="/servers/parties"
						>
							{total > SHOWN ? `See all ${total}` : "Search parties"}
						</Link>
					) : null}
				</div>
				<Button
					nativeButton={false}
					render={<Link href="/servers/parties/new" />}
					size="sm"
					variant="secondary"
				>
					<PlusIcon />
					Start a party
				</Button>
			</div>
			{isPending ? (
				<div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
					<Skeleton className="h-14 w-full rounded-xl" />
					<Skeleton className="h-14 w-full rounded-xl" />
				</div>
			) : null}
			{!isPending && parties.length > 0 ? (
				<ul className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
					{parties.map((party) => (
						<PartyRow key={party.id} party={party} />
					))}
				</ul>
			) : null}
			{!isPending && parties.length === 0 ? (
				<p className="text-muted-foreground text-sm">
					{isError
						? "Parties did not load. Reload the page to try again."
						: "Nobody is looking for a group right now. Start a party and it shows here for 6 hours."}
				</p>
			) : null}
		</section>
	);
}

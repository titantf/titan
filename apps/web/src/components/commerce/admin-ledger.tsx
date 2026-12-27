"use client";

import type { AdminUserPage, AdminUserRow } from "@hype/contracts/admin";
import { Button } from "@hype/ui/components/button";
import { useQuery } from "@tanstack/react-query";
import { ChevronRightIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useState } from "react";

import { SearchField } from "@/components/admin/kit/controls";
import { Person } from "@/components/admin/kit/person";
import { Panel } from "@/components/admin/kit/surface";
import { QueryView } from "@/components/site/query-state";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { api, errorMessage } from "@/lib/api-client";

const MIN_QUERY_LENGTH = 2;

const samplePlayer = (n: number, name: string): AdminUserRow => ({
	avatar: "",
	banExpires: null,
	banned: false,
	createdAt: null,
	id: `sample-${n}`,
	joinedAt: null,
	lastSeenWebAt: null,
	name,
	plusLifetime: false,
	plusStaffPerk: false,
	plusUntil: null,
	role: "user",
	steamId: `7656119800000000${n}`,
	username: null,
});

/** Layout only, never shown: a few players found while the search runs. */
const SAMPLE_RESULTS: AdminUserPage = {
	items: [
		samplePlayer(1, "Heavy Weapons Guy"),
		samplePlayer(2, "Sniper Main"),
		samplePlayer(3, "Payload Pusher"),
	],
	limit: 20,
	page: 1,
	pages: 1,
	total: 3,
};

function Results({ q }: { q: string }) {
	const { data, isPending, error, refetch } = useQuery({
		queryFn: () => api.get<AdminUserPage>("/api/admin/users", { limit: 20, q }),
		queryKey: ["admin", "users", "ledger-search", q],
	});
	if (!(data || isPending)) {
		return (
			<div className="space-y-2 rounded-lg bg-tint p-3 text-sm">
				<p>{errorMessage(error, "The search did not work.")}</p>
				<Button onClick={() => refetch()} size="sm" variant="outline">
					Try again
				</Button>
			</div>
		);
	}
	return (
		<QueryView
			data={data}
			empty={
				<p className="rounded-lg bg-tint p-3 text-muted-foreground text-sm">
					No players found. Check the spelling, or paste the SteamID.
				</p>
			}
			isEmpty={(page) => page.items.length === 0}
			label="Searching"
			loading={isPending}
			sample={SAMPLE_RESULTS}
		>
			{(page) => (
				<ul className="space-y-1">
					{page.items.map((u) => (
						<li key={u.id}>
							<Link
								className="flex items-center justify-between gap-3 rounded-lg p-2 outline-none hover:bg-tint focus-visible:bg-tint focus-visible:ring-2 focus-visible:ring-ring"
								href={`/admin/commerce/ledger/${u.id}` as Route}
							>
								<Person
									avatar={u.avatar}
									name={u.name || "No name"}
									steamId={u.steamId}
									sub={u.steamId}
								/>
								<ChevronRightIcon
									aria-hidden="true"
									className="size-4 shrink-0 text-muted-foreground"
								/>
							</Link>
						</li>
					))}
				</ul>
			)}
		</QueryView>
	);
}

/** /admin/commerce/ledger: find the player whose ledger to open. */
export function LedgerPlayerSearch() {
	const [text, setText] = useState("");
	const q = useDebouncedValue(text.trim(), 300);
	return (
		<Panel className="space-y-3">
			<SearchField
				autoFocus
				label="Find a player by name or SteamID"
				onChange={setText}
				placeholder="Name, [U:1:39738593], STEAM_0:1:19869296 or 7656119…"
				value={text}
			/>
			{q.length >= MIN_QUERY_LENGTH ? (
				<Results q={q} />
			) : (
				<p className="text-muted-foreground text-sm">
					Type at least 2 characters. A SteamID works in any format.
				</p>
			)}
		</Panel>
	);
}

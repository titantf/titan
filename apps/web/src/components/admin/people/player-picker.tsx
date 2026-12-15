"use client";

import type { AdminUserPage, AdminUserRow } from "@hype/contracts/admin";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { Input } from "@hype/ui/components/input";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { Person } from "@/components/admin/kit/person";
import { RolePill } from "@/components/admin/kit/status-pill";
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
		samplePlayer(4, "Medic Mains"),
	],
	limit: 10,
	page: 1,
	pages: 1,
	total: 4,
};

function Results({
	q,
	viewerId,
	onPick,
}: {
	q: string;
	viewerId: string;
	onPick: (user: AdminUserRow) => void;
}) {
	const { data, isPending, error, refetch } = useQuery({
		queryFn: () => api.get<AdminUserPage>("/api/admin/users", { limit: 10, q }),
		queryKey: ["admin", "users", "picker", q],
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
				<ul className="max-h-80 space-y-1 overflow-y-auto">
					{page.items.map((u) => {
						const self = u.id === viewerId;
						return (
							<li key={u.id}>
								<button
									className="flex w-full items-center justify-between gap-3 rounded-lg p-2 text-left outline-none hover:bg-tint focus-visible:bg-tint focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-60"
									disabled={self}
									onClick={() => onPick(u)}
									type="button"
								>
									<Person
										avatar={u.avatar}
										name={u.name || "No name"}
										sub={
											self
												? "This is you. You cannot change your own role."
												: u.steamId
										}
									/>
									<RolePill role={u.role} />
								</button>
							</li>
						);
					})}
				</ul>
			)}
		</QueryView>
	);
}

/** Step one of "Add member": find the player. */
export function PlayerPicker({
	open,
	onOpenChange,
	onPick,
	viewerId,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	onPick: (user: AdminUserRow) => void;
	viewerId: string;
}) {
	const [text, setText] = useState("");
	const q = useDebouncedValue(text.trim(), 300);
	return (
		<Dialog
			onOpenChange={(next) => {
				if (!next) {
					setText("");
				}
				onOpenChange(next);
			}}
			open={open}
		>
			<DialogContent>
				<DialogHeader>
					<DialogTitle>Add a team member</DialogTitle>
					<DialogDescription>
						Find the player first. You choose the role in the next step.
					</DialogDescription>
				</DialogHeader>
				<Input
					aria-label="Find a player by name or SteamID"
					autoFocus
					onChange={(e) => setText(e.target.value)}
					placeholder="Name, [U:1:39738593], STEAM_0:1:19869296 or 7656119…"
					type="search"
					value={text}
				/>
				{q.length >= MIN_QUERY_LENGTH ? (
					<Results
						onPick={(user) => {
							setText("");
							onPick(user);
						}}
						q={q}
						viewerId={viewerId}
					/>
				) : (
					<p className="text-muted-foreground text-sm">
						Type at least 2 characters. A SteamID works in any format.
					</p>
				)}
			</DialogContent>
		</Dialog>
	);
}

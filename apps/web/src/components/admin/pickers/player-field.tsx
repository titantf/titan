"use client";

import type { AdminUserRow } from "@hype/contracts/admin";
import { Button } from "@hype/ui/components/button";
import { Skeleton } from "@hype/ui/components/skeleton";
import { useQuery } from "@tanstack/react-query";
import { SearchIcon } from "lucide-react";
import { useState } from "react";

import { Person, staffPlayerHref } from "@/components/admin/kit/person";
import { StatusPill } from "@/components/admin/kit/status-pill";
import { CreditsIcon, GemsIcon } from "@/components/core/currency-icon";
import { api, errorMessage } from "@/lib/api-client";
import { formatCreditsFull } from "@/lib/format";
import { formatViewerDate } from "@/lib/utc";

import { PickerShell } from "./picker-shell";
import { PlayerSearch } from "./player-search";

/** GET /api/commerce/admin/players/resolve: who, and what they have now. */
export interface PlayerBalances {
	avatar: string;
	/** Integer cents. */
	credits: number;
	gems: number;
	id: string;
	name: string;
	plusLifetime: boolean;
	plusUntil: string | null;
	steamId: string;
}

/** What the picker hands back (a row of the staff player search). */
export type PickedPlayer = Pick<
	AdminUserRow,
	"avatar" | "id" | "name" | "steamId"
>;

/** What a grant will add, shown as "now → after" in the confirm step. */
export interface BalanceChange {
	credits?: number;
	gems?: number;
	plusMonths?: number;
}

export const playerBalancesKey = (steamId: string) =>
	["commerce", "admin", "player", steamId] as const;

export function usePlayerBalances(steamId: string | null, enabled = true) {
	return useQuery({
		enabled: enabled && steamId !== null,
		queryFn: () =>
			api.get<PlayerBalances>("/api/commerce/admin/players/resolve", {
				steamId: steamId ?? "",
			}),
		queryKey: playerBalancesKey(steamId ?? ""),
	});
}

function plusLine(b: PlayerBalances): string {
	if (b.plusLifetime) {
		return "Titan+ for life";
	}
	if (b.plusUntil && new Date(b.plusUntil).getTime() > Date.now()) {
		return `Titan+ until ${formatViewerDate(b.plusUntil)}`;
	}
	return b.plusUntil
		? `Titan+ ended ${formatViewerDate(b.plusUntil)}`
		: "No Titan+";
}

const isActivePlus = (b: PlayerBalances) =>
	b.plusLifetime ||
	(b.plusUntil !== null && new Date(b.plusUntil).getTime() > Date.now());

function Arrow({ after }: { after: string | null }) {
	return after ? (
		<span className="text-success">
			{" "}
			→ <span className="font-medium">{after}</span>
		</span>
	) : null;
}

/**
 * A player's face, name and current Titan+, gems and credits; with a
 * `change`, what each becomes. Links to their staff page. `balances={false}`
 * shows only who (for mod forms: the balance lookup is admin only).
 */
export function PlayerSummary({
	player,
	change,
	balances: withBalances = true,
}: {
	player: PickedPlayer;
	change?: BalanceChange;
	balances?: boolean;
}) {
	const balances = usePlayerBalances(player.steamId, withBalances);
	const b = withBalances ? balances.data : undefined;
	return (
		<div className="space-y-2 rounded-lg bg-tint p-3">
			<Person
				avatar={b?.avatar ?? player.avatar}
				id={b?.id ?? player.id}
				name={b?.name || player.name || "No name"}
				steamId={player.steamId}
				sub={player.steamId}
			/>
			{b ? (
				<dl className="grid gap-1 text-sm sm:grid-cols-3">
					<div className="flex items-center gap-1.5">
						<dt className="sr-only">Titan+</dt>
						<dd>
							<StatusPill dot tone={isActivePlus(b) ? "accent" : "neutral"}>
								{plusLine(b)}
							</StatusPill>
							{change?.plusMonths ? (
								<span className="block text-success text-xs">
									+{change.plusMonths} mo
								</span>
							) : null}
						</dd>
					</div>
					<div className="flex items-center gap-1.5 tabular-nums">
						<GemsIcon aria-hidden className="size-4" />
						<dt className="sr-only">Gems</dt>
						<dd>
							{b.gems.toLocaleString("en-US")}
							<Arrow
								after={
									change?.gems
										? (b.gems + change.gems).toLocaleString("en-US")
										: null
								}
							/>
						</dd>
					</div>
					<div className="flex items-center gap-1.5 tabular-nums">
						<CreditsIcon aria-hidden className="size-4" />
						<dt className="sr-only">Credits</dt>
						<dd>
							{formatCreditsFull(b.credits)}
							<Arrow
								after={
									change?.credits
										? formatCreditsFull(b.credits + change.credits)
										: null
								}
							/>
						</dd>
					</div>
				</dl>
			) : null}
			{withBalances && balances.isPending ? (
				<Skeleton className="h-6 w-full max-w-md" />
			) : null}
			{withBalances && balances.error ? (
				<p className="text-destructive text-sm">
					{errorMessage(balances.error, "Couldn't load what they have.")}
				</p>
			) : null}
		</div>
	);
}

/**
 * The player box of a staff form: "Choose a player" opens the shared player
 * search (a bottom sheet on phones); once picked it shows who and what they
 * have, with Change.
 */
export function PlayerField({
	value,
	onChange,
	label = "Player",
	balances = true,
}: {
	value: PickedPlayer | null;
	onChange: (player: PickedPlayer | null) => void;
	label?: string;
	/** false: show who only (mod forms; the balance lookup is admin only). */
	balances?: boolean;
}) {
	const [open, setOpen] = useState(false);
	return (
		<div className="space-y-1.5">
			<div className="flex items-center justify-between gap-2">
				<span className="font-medium text-sm">{label}</span>
				{value ? (
					<div className="flex gap-1">
						<Button
							nativeButton={false}
							render={<a href={staffPlayerHref(value.id)} />}
							size="xs"
							variant="ghost"
						>
							Open player
						</Button>
						<Button onClick={() => setOpen(true)} size="xs" variant="outline">
							Change
						</Button>
					</div>
				) : null}
			</div>
			{value ? (
				<PlayerSummary balances={balances} player={value} />
			) : (
				<button
					className="flex h-10 w-full items-center gap-2 rounded-lg bg-input px-3 text-left text-muted-foreground text-sm outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
					onClick={() => setOpen(true)}
					type="button"
				>
					<SearchIcon aria-hidden className="size-4 shrink-0" />
					<span className="truncate">Name, SteamID or profile link</span>
				</button>
			)}
			<PickerShell
				description="Search by name, a SteamID in any format or a Steam profile link."
				onOpenChange={setOpen}
				open={open}
				title="Choose a player"
			>
				<PlayerSearch
					onPick={(user) => {
						onChange({
							avatar: user.avatar,
							id: user.id,
							name: user.name,
							steamId: user.steamId,
						});
						setOpen(false);
					}}
					trailing={(u) =>
						u.plusLifetime ||
						(u.plusUntil && new Date(u.plusUntil).getTime() > Date.now()) ? (
							<StatusPill tone="accent">Titan+</StatusPill>
						) : null
					}
				/>
			</PickerShell>
		</div>
	);
}

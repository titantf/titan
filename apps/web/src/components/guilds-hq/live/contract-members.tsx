"use client";

import type {
	GuildContractMember,
	GuildPickedContract,
} from "@hype/contracts/guild-contracts";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { cn } from "@hype/ui/lib/utils";
import { HourglassIcon, UsersIcon } from "lucide-react";
import { useState } from "react";

import { ReadFlairName } from "@/components/player/read-flair-name";
import { PlayerBadges } from "@/components/player/row-badges";
import { PlayerLink } from "@/components/social/profile-hover";
import { useNow } from "@/hooks/use-now";

import { PlayerFace } from "../parts";
import { amount } from "../words";

/** "21:04:09": hours, minutes and seconds left on a running clock. */
export function clock(ms: number): string {
	const total = Math.max(0, Math.ceil(ms / 1000));
	const two = (n: number) => String(n).padStart(2, "0");
	const hours = Math.floor(total / 3600);
	const minutes = Math.floor((total % 3600) / 60);
	return `${hours}:${two(minutes)}:${two(total % 60)}`;
}

/** Ms until `countsFrom`, or 0 once it has passed (or there is none). */
const msUntil = (countsFrom: string | null | undefined, nowMs: number) =>
	countsFrom ? Math.max(0, new Date(countsFrom).getTime() - nowMs) : 0;

/**
 * The viewer's own wait as a new member, ticking each second. A pick they take
 * in their first 24 hours never adds points, also when they finish it later.
 */
export function MyCountdown({ countsFrom }: { countsFrom: string }) {
	const nowMs = useNow(1000);
	const left = msUntil(countsFrom, nowMs);
	return (
		<p className="flex items-center gap-1.5 text-muted-foreground text-xs">
			<HourglassIcon aria-hidden="true" className="size-3.5 shrink-0" />
			{left > 0 ? (
				<span>
					Wait{" "}
					<time
						className="font-semibold text-foreground tabular-nums"
						dateTime={countsFrom}
					>
						{clock(left)}
					</time>{" "}
					to take it: taken earlier, it adds no points for the guild.
				</span>
			) : (
				<span>
					Taken from now on, it counts for the guild. Taken earlier, it does
					not: drop it and take it again.
				</span>
			)}
		</p>
	);
}

/** Where one member stands: waiting (with the clock), at the cap, or ready. */
function MemberState({
	cap,
	member,
	nowMs,
}: {
	cap: number;
	member: GuildContractMember;
	nowMs: number;
}) {
	const left = msUntil(member.countsFrom, nowMs);
	if (left > 0) {
		return (
			<span className="text-muted-foreground">
				Counts in{" "}
				<time
					className="font-semibold text-foreground tabular-nums"
					dateTime={member.countsFrom ?? undefined}
				>
					{clock(left)}
				</time>
			</span>
		);
	}
	if (member.counted >= cap) {
		return <span className="text-muted-foreground">At the cap</span>;
	}
	return <span className="font-semibold text-foreground">Ready</span>;
}

/** The list, mounted only while the dialog is open, so the clock ticks then. */
function MemberRows({ contract }: { contract: GuildPickedContract }) {
	const nowMs = useNow(1000);
	return (
		<ol aria-label="Every member's part" className="-mx-1 flex flex-col">
			{(contract.members ?? []).map((member) => (
				<li
					className="flex items-center gap-2.5 rounded-lg px-1 py-2"
					key={member.player.userId}
				>
					<PlayerFace className="size-8" player={member.player} />
					<div className="min-w-0 flex-1">
						<p className="flex items-center gap-1.5">
							<PlayerLink
								className="truncate font-medium hover:underline"
								steamId={member.player.steamId}
							>
								<ReadFlairName steamId={member.player.steamId}>
									{member.player.name}
								</ReadFlairName>
							</PlayerLink>
							<PlayerBadges
								marks="contributor"
								steamId={member.player.steamId}
							/>
						</p>
						<p className="text-xs">
							<MemberState cap={contract.cap} member={member} nowMs={nowMs} />
						</p>
					</div>
					<p
						className={cn(
							"shrink-0 text-right tabular-nums",
							member.counted === 0 && "text-muted-foreground"
						)}
					>
						<span className="font-semibold">{amount(member.counted)}</span>
						<span className="text-muted-foreground text-xs">
							{" "}
							/ {amount(contract.cap)}
						</span>
					</p>
				</li>
			))}
		</ol>
	);
}

/**
 * "Every member": a button that opens the list of all members with what each
 * added to this contract, and a ticking clock for new members whose runs do
 * not count yet. Only the running week sends the list (`contract.members`).
 */
export function ContractMembersButton({
	contract,
}: {
	contract: GuildPickedContract;
}) {
	const [open, setOpen] = useState(false);
	if (!contract.members || contract.members.length === 0) {
		return null;
	}
	return (
		<>
			<Button
				className="-my-1 -ml-2 text-foreground"
				onClick={() => setOpen(true)}
				size="sm"
				variant="ghost"
			>
				<UsersIcon aria-hidden="true" />
				Every member
			</Button>
			<Dialog onOpenChange={setOpen} open={open}>
				<DialogContent className="sm:max-w-md">
					<DialogHeader>
						<DialogTitle className="font-display font-extrabold text-2xl uppercase">
							{contract.name}
						</DialogTitle>
						<DialogDescription>
							Each member adds up to {amount(contract.cap)} points. A new member
							can add 24 hours after they join (the clock, then Ready): taken
							before that, the contract adds nothing. Nor does one finished
							before the guild picked it.
						</DialogDescription>
					</DialogHeader>
					<MemberRows contract={contract} />
				</DialogContent>
			</Dialog>
		</>
	);
}

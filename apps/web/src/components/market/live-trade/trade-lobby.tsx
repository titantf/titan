"use client";

import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { Label } from "@hype/ui/components/label";
import { ArrowLeftRightIcon } from "lucide-react";
import { useState } from "react";

import { avatarSrc } from "@/components/market/item-tile";
import { PlayerLevel } from "@/components/player/player-level";
import { PlayerPicture } from "@/components/player/player-picture";
import { SignInRequired } from "@/components/site/sign-in-required";
import { useFormErrors } from "@/hooks/use-form-errors";

import type { InviteCandidate, TradePlayer } from "./types";

type InviteStatus = "online" | "offline" | "busy" | "self";

const STATUS_HINT: Record<Exclude<InviteStatus, "online">, string> = {
	busy: "In a live trade",
	offline: "Offline",
	self: "That's you",
};

/**
 * "Live trade" for one player: the hook for a profile page, a chat user
 * menu and the lists here. A live trade needs both players online, so the
 * button says why it is off instead of failing after the click.
 */
export function InviteButton({
	className,
	onInvite,
	size = "sm",
	status,
	user,
}: {
	className?: string;
	onInvite: (user: TradePlayer) => void;
	size?: "sm" | "default";
	status: InviteStatus;
	user: TradePlayer;
}) {
	const off = status !== "online";
	return (
		<Button
			aria-label={`Invite ${user.name} to a live trade`}
			className={className}
			disabled={off}
			onClick={() => onInvite(user)}
			size={size}
			title={off ? STATUS_HINT[status] : undefined}
			variant="outline"
		>
			<ArrowLeftRightIcon data-icon="inline-start" />
			{off ? STATUS_HINT[status] : "Live trade"}
		</Button>
	);
}

const HOW = [
	[
		"Invite",
		"The other player has 1 minute to accept. Both of you must be online.",
	],
	[
		"Trade at one table",
		"Each of you puts items, credits and gems on your own side. You see every change as it happens.",
	],
	[
		"Ready, then confirm",
		"Any change clears Ready for both. When both are ready you get a final review, then you both confirm.",
	],
] as const;

/**
 * Where a live trade starts on the trading page: invite by name, Steam ID
 * or trade URL, or pick someone who is online now.
 */
export function LiveTradeLobby({
	candidates,
	onInvite,
	onInviteByName,
	signedIn,
}: {
	candidates: InviteCandidate[];
	onInvite: (user: TradePlayer) => void;
	/** Looks the player up, then invites them. */
	onInviteByName: (query: string) => void;
	signedIn: boolean;
}) {
	const form = useFormErrors();
	const [query, setQuery] = useState("");
	if (!signedIn) {
		return (
			<SignInRequired
				callbackURL="/trading?view=live"
				description="Live trades use your own inventory, so you need to be signed in."
				title="Sign in to trade live"
			/>
		);
	}
	return (
		<div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
			<div className="space-y-4">
				<section className="space-y-3 rounded-2xl bg-card p-4">
					<div>
						<h2 className="font-semibold">Invite a player</h2>
						<p className="text-muted-foreground text-sm">
							Nothing is held or moved by an invite.
						</p>
					</div>
					<form
						className="flex flex-col gap-2 sm:flex-row sm:items-start"
						noValidate
						onSubmit={form.onSubmit(() => onInviteByName(query.trim()))}
					>
						<div className="min-w-0 flex-1 space-y-1">
							<Label className="sr-only" htmlFor="live-trade-player">
								Player name, Steam ID or trade URL
							</Label>
							<Input
								{...form.invalid("live-trade-player")}
								id="live-trade-player"
								onChange={(e) => {
									setQuery(e.target.value);
									form.clear("live-trade-player");
								}}
								placeholder="Player name, Steam ID or trade URL"
								required
								value={query}
							/>
							{form.error("live-trade-player")}
						</div>
						<Button type="submit">Send invite</Button>
					</form>
				</section>
				<section
					aria-labelledby="live-trade-online"
					className="overflow-hidden rounded-2xl bg-card"
				>
					<div className="flex min-h-12 items-baseline gap-2 border-b px-4 py-3">
						<h2 className="font-semibold text-sm" id="live-trade-online">
							Online now
						</h2>
						<span className="text-muted-foreground text-xs">
							Friends and players you traded with
						</span>
					</div>
					{candidates.length === 0 ? (
						<p className="px-4 py-8 text-center text-muted-foreground text-sm">
							Nobody you know is online. Invite a player by name above.
						</p>
					) : (
						<ul className="divide-y">
							{candidates.map(({ busy, note, user }) => (
								<li
									className="flex items-center justify-between gap-3 px-4 py-2.5"
									key={user.userId}
								>
									<div className="flex min-w-0 items-center gap-3">
										<PlayerPicture
											className="size-9"
											player={{ ...user, avatar: avatarSrc(user.avatar) }}
										/>
										<div className="min-w-0">
											<p className="flex items-center gap-1.5 font-medium text-sm">
												<span className="truncate">{user.name}</span>
												<PlayerLevel steamId={user.steamId} />
											</p>
											<p className="truncate text-muted-foreground text-xs">
												{note}
											</p>
										</div>
									</div>
									<InviteButton
										onInvite={onInvite}
										status={busy ? "busy" : "online"}
										user={user}
									/>
								</li>
							))}
						</ul>
					)}
				</section>
			</div>
			<ol className="space-y-3 rounded-2xl bg-card p-4">
				{HOW.map(([title, text], index) => (
					<li className="flex gap-3" key={title}>
						<span className="font-display font-extrabold text-2xl text-brand-text tabular-nums leading-none">
							{index + 1}
						</span>
						<div className="space-y-0.5">
							<p className="font-medium text-sm">{title}</p>
							<p className="text-muted-foreground text-sm">{text}</p>
						</div>
					</li>
				))}
			</ol>
		</div>
	);
}

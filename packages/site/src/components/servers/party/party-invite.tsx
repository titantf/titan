"use client";

import type { Party } from "@hype/contracts/party";
import { PARTY_JOIN_MODES, partyPath } from "@hype/contracts/party-limits";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { CheckIcon, CopyIcon, LinkIcon, RefreshCwIcon } from "lucide-react";
import { useEffect, useState } from "react";

import {
	type Recipient,
	RecipientPicker,
} from "@/components/commerce/recipient-picker";
import { ConfirmButton } from "@/components/core/confirm-button";
import { FilterChip } from "@/components/site/filter-chip";
import { platform } from "@/lib/platform";
import { toast } from "@/lib/toast";

import { JOIN_MODES, leaderOf, placesLeft } from "./party-model";
import { useInviteToParty, useNewCode, usePartySettings } from "./use-party";

const BOX = "rounded-2xl bg-tint p-3.5";
const HEADING = "font-semibold text-[13px]";
const HINT = "mt-2 text-muted-foreground text-xs";
/** How long "Copied" stands on the button. */
const COPIED_MS = 2000;

/** Who gets in without an invite: the leader picks, everybody reads. */
export function JoinModeBox({ party }: { party: Party }) {
	const settings = usePartySettings();
	const mode =
		(settings.isPending ? settings.variables?.joinMode : undefined) ??
		party.joinMode;
	if (!party.leading) {
		return (
			<div className={BOX}>
				<h3 className={HEADING}>Who can join</h3>
				<p className="mt-2 font-semibold text-sm">{JOIN_MODES[mode].label}</p>
				<p className={HINT}>{JOIN_MODES[mode].memberHint(leaderOf(party))}</p>
			</div>
		);
	}
	return (
		<fieldset className={BOX}>
			<legend className={`float-left ${HEADING}`}>Who can join</legend>
			<div className="clear-both flex flex-wrap gap-1.5 pt-2.5">
				{PARTY_JOIN_MODES.map((joinMode) => (
					<FilterChip
						key={joinMode}
						onClick={() => {
							if (joinMode !== mode) {
								settings.mutate({ joinMode });
							}
						}}
						pressed={joinMode === mode}
					>
						{JOIN_MODES[joinMode].label}
					</FilterChip>
				))}
			</div>
			<p className={HINT}>{JOIN_MODES[mode].hint}</p>
		</fieldset>
	);
}

type Copied = "code" | "link" | null;

function useCopy() {
	const [copied, setCopied] = useState<Copied>(null);
	useEffect(() => {
		if (!copied) {
			return;
		}
		const timer = setTimeout(() => setCopied(null), COPIED_MS);
		return () => clearTimeout(timer);
	}, [copied]);
	const copy = async (what: "code" | "link", text: string) => {
		try {
			await navigator.clipboard.writeText(text);
			setCopied(what);
		} catch {
			toast.error("Your browser did not allow the copy.");
		}
	};
	return { copied, copy };
}

/** The code and the link: whoever has one comes straight in. */
export function InviteBox({ party }: { party: Party }) {
	const { copied, copy } = useCopy();
	const newCode = useNewCode();
	return (
		<div className={BOX}>
			<div className="flex min-h-7 items-center justify-between gap-2">
				<h3 className={HEADING}>Invite</h3>
				{party.leading ? (
					<ConfirmButton
						busy={newCode.isPending}
						className="rounded-full"
						confirmLabel="Make a new code"
						description="The old code and link stop working."
						label="Make a new code"
						onConfirm={() => newCode.mutate()}
						size="icon-sm"
						title="Make a new code?"
						variant="secondary"
					>
						<RefreshCwIcon />
					</ConfirmButton>
				) : null}
			</div>
			<div className="mt-1 flex flex-wrap items-center gap-2">
				<p className="mr-auto select-all font-display font-extrabold text-xl tracking-[0.06em]">
					{party.code}
				</p>
				<div className="flex items-center gap-2">
					<Button
						onClick={() => copy("code", party.code)}
						size="sm"
						variant="secondary"
					>
						{copied === "code" ? <CheckIcon /> : <CopyIcon />}
						{copied === "code" ? "Copied" : "Copy code"}
					</Button>
					<Button
						aria-label={copied === "link" ? "Copied" : "Copy invite link"}
						className="rounded-full"
						onClick={() =>
							copy("link", `${platform().origin()}${partyPath(party.code)}`)
						}
						size="icon-sm"
						title="Copy invite link"
						variant="secondary"
					>
						{copied === "link" ? <CheckIcon /> : <LinkIcon />}
					</Button>
				</div>
			</div>
			<p className={HINT}>Anyone with the code or link comes straight in.</p>
		</div>
	);
}

/** Pick a player and send; it stays, so several can follow each other. */
export function InvitePlayer({ party }: { party: Party }) {
	const [player, setPlayer] = useState<Recipient | null>(null);
	const invite = useInviteToParty(() => setPlayer(null));
	if (placesLeft(party) === 0) {
		return <p className="text-muted-foreground text-sm">The party is full.</p>;
	}
	return (
		<div className="space-y-2">
			<RecipientPicker onChange={setPlayer} value={player} />
			{player ? (
				<Button
					busy={invite.isPending}
					className="w-full bg-brand text-brand-foreground hover:bg-brand/90"
					onClick={() =>
						invite.mutate({ name: player.name, steamId: player.steamId })
					}
					size="lg"
				>
					Send invite
				</Button>
			) : null}
			{party.invited.length > 0 ? (
				<p className="text-muted-foreground text-xs">
					Invited: {party.invited.map(({ name }) => name).join(", ")}
				</p>
			) : null}
		</div>
	);
}

/** Behind an open place: a dialog, on phones a bottom drawer. */
export function PartyInviteDialog({
	onOpenChange,
	open,
	party,
}: {
	onOpenChange: (open: boolean) => void;
	open: boolean;
	party: Party;
}) {
	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent className="sm:max-w-md">
				<DialogHeader>
					<DialogTitle>Invite to your party</DialogTitle>
					<DialogDescription>
						They get a notice with a Join button. You need not be friends on
						Steam.
					</DialogDescription>
				</DialogHeader>
				<InvitePlayer party={party} />
				<InviteBox party={party} />
			</DialogContent>
		</Dialog>
	);
}

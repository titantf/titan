"use client";

import type { Party, PartyInvite, PartyState } from "@hype/contracts/party";
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { useEffect, useRef, useState } from "react";

import { MapPicture } from "@/components/servers/map-picture";
import { JoinPartyButton } from "@/components/servers/party/join-party-button";
import { PartyChat } from "@/components/servers/party/party-chat";
import { PartyFoot } from "@/components/servers/party/party-foot";
import {
	InviteBox,
	JoinModeBox,
} from "@/components/servers/party/party-invite";
import {
	PartyMembers,
	PartyRequests,
} from "@/components/servers/party/party-members";
import {
	PARTY_ID,
	partyTitle,
	targetLine,
} from "@/components/servers/party/party-model";
import {
	PartyHeadButtons,
	type PartySheet,
	PartySheets,
} from "@/components/servers/party/party-sheets";
import { PartyTabs } from "@/components/servers/party/party-tabs";
import { useDeclineInvite } from "@/components/servers/party/use-party";
import { useMe } from "@/hooks/use-me";
import { useOnScreen } from "@/hooks/use-on-screen";
import { prefersReducedMotion } from "@/lib/a11y";
import { countLabel } from "@/lib/format";

const ON_PICTURE = "bg-white/18 text-white hover:bg-white/28";

type Part = "chat" | "party";

const PART_ID: Record<Part, string> = {
	chat: "party-panel-chat",
	party: "party-panel-party",
};
const partId = (part: Part) => PART_ID[part];

function Panel({ party, steamId }: { party: Party; steamId: string | null }) {
	// The bar goes away while the panel is on screen (corner.css).
	const { onScreen, ref } = useOnScreen<HTMLElement>();
	const [sheet, setSheet] = useState<PartySheet>(null);
	const [part, setPart] = useState<Part>("party");
	return (
		<section
			aria-labelledby="party-title"
			className="@container overflow-hidden rounded-[28px] bg-card max-md:hidden"
			data-party-panel={onScreen ? "shown" : "away"}
			ref={ref}
		>
			<div className="relative flex min-h-33 items-end gap-4 p-5 text-white">
				<MapPicture
					className="absolute inset-0 size-full"
					map={party.map}
					px={1200}
				/>
				<span
					aria-hidden="true"
					className="absolute inset-0 bg-[linear-gradient(90deg,rgb(0_0_0/0.82),rgb(0_0_0/0.35)_70%,rgb(0_0_0/0.5))]"
				/>
				<div className="relative min-w-0 flex-1">
					<p className="font-semibold text-sm">
						{party.target ? "Your party plays" : "Your party"}
					</p>
					<h2
						className="mt-0.5 line-clamp-2 font-display font-extrabold text-[28px] uppercase leading-tight"
						id="party-title"
					>
						{partyTitle(party)}
					</h2>
					<p className="mt-1 text-[13px] tabular-nums">
						{targetLine(party)}. {party.members.length} of{" "}
						{countLabel(party.size, "player")}
					</p>
				</div>
				<div className="relative flex shrink-0 gap-2 self-start">
					<PartyHeadButtons
						className={ON_PICTURE}
						onSheet={setSheet}
						party={party}
					/>
				</div>
			</div>
			<PartyTabs
				className="@min-[860px]:hidden px-4 pt-4"
				controls={partId}
				onTab={setPart}
				tab={part}
				tabs={[
					{
						id: "party",
						label: "Party",
						note: `${party.members.length}/${party.size}`,
					},
					{ id: "chat", label: "Chat", unread: party.chat.unread },
				]}
			/>
			{/* With room for both the chat stands beside the party, as tall as it. */}
			<div className="grid @min-[860px]:grid-cols-[minmax(0,1fr)_336px]">
				<div
					className={cn(
						"@min-[860px]:block space-y-4 p-5 pb-0",
						part === "party" ? "" : "hidden"
					)}
					id={PART_ID.party}
					role="tabpanel"
				>
					<PartyRequests requests={party.requests} />
					<PartyMembers
						className="grid grid-cols-2 gap-2"
						look="tiles"
						onInvite={() => setSheet("invite")}
						party={party}
						steamId={steamId}
					/>
					<div className="grid grid-cols-2 gap-2">
						<JoinModeBox party={party} />
						<InviteBox party={party} />
					</div>
				</div>
				<div
					className={cn(
						"relative @min-[860px]:col-start-2 @min-[860px]:row-span-2 @min-[860px]:row-start-1 @min-[860px]:block @min-[860px]:h-auto h-96 @min-[860px]:min-h-96 @min-[860px]:bg-tint",
						part === "chat" ? "" : "hidden"
					)}
					id={PART_ID.chat}
					role="tabpanel"
				>
					<div className="absolute inset-0 flex flex-col">
						<h3 className="@max-[860px]:sr-only px-4 pt-4 font-semibold text-sm">
							Party chat
						</h3>
						<PartyChat className="flex-1" party={party} />
					</div>
				</div>
				<div className="p-5 @max-[860px]:pt-4">
					<PartyFoot
						onPick={() => setSheet("pick")}
						party={party}
						steamId={steamId}
					/>
				</div>
			</div>
			<PartySheets onSheet={setSheet} party={party} sheet={sheet} />
		</section>
	);
}

function Invite({ invite }: { invite: PartyInvite }) {
	const decline = useDeclineInvite();
	return (
		<li className="flex flex-wrap items-center gap-3 rounded-[20px] bg-card p-3">
			<MapPicture
				className="h-14 w-18 shrink-0 rounded-xl"
				height={56}
				map={invite.map}
				px={72}
				width={72}
			/>
			<div className="min-w-0 flex-1 basis-40">
				<p className="font-semibold text-sm">
					{invite.from} invites you to their party
				</p>
				<p className="text-[13px] text-muted-foreground tabular-nums">
					{invite.title || "Nothing picked yet"}. {invite.count} of{" "}
					{countLabel(invite.size, "player")}
				</p>
			</div>
			<div className="flex gap-2">
				<Button
					busy={decline.isPending}
					onClick={() => decline.mutate({ id: invite.id })}
					size="lg"
					variant="secondary"
				>
					Not now
				</Button>
				<JoinPartyButton id={invite.id} label="Join party" />
			</div>
		</li>
	);
}

/**
 * Your party on the Play page (#2202), under the stage: who asks you into
 * theirs, then the one you are in. A phone has the invites here and its party
 * in the drawer behind the bar.
 */
export function PartyPanel({ invites, party }: PartyState) {
	const { data: me } = useMe();
	const ref = useRef<HTMLDivElement>(null);
	useEffect(() => {
		// The panel comes after the page: a link to it scrolls there now.
		if (window.location.hash === `#${PARTY_ID}`) {
			ref.current?.scrollIntoView({
				behavior: prefersReducedMotion() ? "auto" : "smooth",
				block: "start",
			});
		}
	}, []);
	return (
		<div
			className={
				invites.length > 0
					? "scroll-mt-20 space-y-3"
					: "scroll-mt-20 max-md:hidden"
			}
			id={PARTY_ID}
			ref={ref}
		>
			{invites.length > 0 ? (
				<ul aria-label="Invites to a party" className="space-y-2">
					{invites.map((invite) => (
						<Invite invite={invite} key={invite.id} />
					))}
				</ul>
			) : null}
			{party ? (
				<Panel party={party} steamId={me?.profile?.steamId ?? null} />
			) : null}
		</div>
	);
}

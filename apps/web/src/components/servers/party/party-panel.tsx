"use client";

import type { Party, PartyInvite, PartyState } from "@hype/contracts/party";
import { Button } from "@hype/ui/components/button";
import { type RefObject, useEffect, useRef, useState } from "react";

import { MapPicture } from "@/components/servers/map-picture";
import { useMe } from "@/hooks/use-me";
import { prefersReducedMotion } from "@/lib/a11y";
import { countLabel } from "@/lib/format";

import { JoinPartyButton } from "./join-party-button";
import { PartyFoot } from "./party-foot";
import { InviteBox, JoinModeBox } from "./party-invite";
import { PartyMembers, PartyRequests } from "./party-members";
import { PARTY_ID, partyTitle, targetLine } from "./party-model";
import { PartyHeadButtons, type PartySheet, PartySheets } from "./party-sheets";
import { useDeclineInvite } from "./use-party";

const ON_PICTURE = "bg-white/18 text-white hover:bg-white/28";

/** Tells the bar whether the panel is on screen (corner.css hides the bar). */
function useOnScreen(ref: RefObject<HTMLElement | null>): boolean {
	const [shown, setShown] = useState(false);
	useEffect(() => {
		const panel = ref.current;
		if (!panel || typeof IntersectionObserver === "undefined") {
			return;
		}
		const observer = new IntersectionObserver(([entry]) => {
			setShown(entry?.isIntersecting ?? false);
		});
		observer.observe(panel);
		return () => observer.disconnect();
	}, [ref]);
	return shown;
}

function Panel({ party, steamId }: { party: Party; steamId: string | null }) {
	const ref = useRef<HTMLElement>(null);
	const [sheet, setSheet] = useState<PartySheet>(null);
	const shown = useOnScreen(ref);
	return (
		<section
			aria-labelledby="party-title"
			className="@container overflow-hidden rounded-[28px] bg-card max-md:hidden"
			data-party-panel={shown ? "shown" : "away"}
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
			<div className="space-y-4 p-5">
				<PartyRequests requests={party.requests} />
				<PartyMembers
					className="grid @min-[860px]:grid-cols-3 grid-cols-2 gap-2"
					look="tiles"
					onInvite={() => setSheet("invite")}
					party={party}
					steamId={steamId}
				/>
				<div className="grid grid-cols-2 gap-2">
					<JoinModeBox party={party} />
					<InviteBox party={party} />
				</div>
				<PartyFoot
					onPick={() => setSheet("pick")}
					party={party}
					steamId={steamId}
				/>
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

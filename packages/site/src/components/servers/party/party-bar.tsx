"use client";

import type { Party } from "@hype/contracts/party";
import { useQueryClient } from "@tanstack/react-query";
import { ChevronUpIcon } from "lucide-react";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

import { PlayerPicture } from "@/components/player/player-picture";
import { MapPicture } from "@/components/servers/map-picture";
import { useMe } from "@/hooks/use-me";
import { useServerNow } from "@/hooks/use-server-now";
import { countLabel } from "@/lib/format";

import { ReadyButton } from "./party-foot";
import { barLine, myselfIn, PARTY_ID, partyTitle } from "./party-model";
import { onShowParty, scrollToPanel } from "./show-party";
import { PARTY_QUERY_KEY, useParty, useWaits } from "./use-party";

/* The window's code comes with its first press. */
const PartyWindow = dynamic(
	() => import("./party-window").then((m) => m.PartyWindow),
	{ ssr: false }
);

const FACES = 3;

function Faces({ party, steamId }: { party: Party; steamId: string | null }) {
	const others = party.members.filter((member) => member.steamId !== steamId);
	return (
		<span aria-hidden="true" className="flex shrink-0 -space-x-2">
			{others.slice(0, FACES).map((member) => (
				<PlayerPicture
					className="size-7 ring-2 ring-popover"
					key={member.steamId}
					player={member}
				/>
			))}
		</span>
	);
}

function Bar({ party, steamId }: { party: Party; steamId: string | null }) {
	const bar = useRef<HTMLElement>(null);
	const pathname = usePathname();
	const [open, setOpen] = useState(false);
	const [opened, setOpened] = useState(false);
	const line = barLine(party, useWaits(), { now: useServerNow(), steamId });
	const { unread } = party.chat;
	const late = party.play === null && myselfIn(party, steamId)?.ready === false;

	const show = useCallback(() => {
		if (!scrollToPanel()) {
			setOpened(true);
			setOpen(true);
		}
	}, []);

	useEffect(() => onShowParty(show), [show]);

	// A notice leads to /servers#party: a phone has the party in the drawer.
	// biome-ignore lint/correctness/useExhaustiveDependencies: every page asks again
	useEffect(() => {
		const answer = () => {
			if (window.location.hash !== `#${PARTY_ID}`) {
				return;
			}
			if (window.matchMedia("(width < 48rem)").matches) {
				const { pathname: path, search } = window.location;
				window.history.replaceState(null, "", `${path}${search}`);
				show();
			}
		};
		answer();
		window.addEventListener("hashchange", answer);
		return () => window.removeEventListener("hashchange", answer);
	}, [pathname, show]);

	return (
		<>
			<section
				aria-label="Your party"
				className="party-bar fixed z-30 flex items-center gap-3 bg-popover p-2 pr-3 text-popover-foreground shadow-xl print:hidden"
				data-party-bar=""
				ref={bar}
			>
				<button
					aria-expanded={open}
					aria-label={
						unread > 0
							? `Open your party, ${countLabel(unread, "new message")}`
							: "Open your party"
					}
					className="absolute inset-0 rounded-[inherit] outline-none focus-visible:ring-2 focus-visible:ring-ring"
					onClick={() => (open ? setOpen(false) : show())}
					type="button"
				/>
				<span className="relative shrink-0">
					<MapPicture
						className="h-10 w-13 rounded-xl"
						height={40}
						map={party.map}
						px={52}
						width={52}
					/>
					{unread > 0 ? (
						<span
							aria-hidden="true"
							className="absolute -top-1 -right-1 size-3 rounded-full bg-brand ring-2 ring-popover"
						/>
					) : null}
				</span>
				<div className="pointer-events-none min-w-0 flex-1">
					<p className="truncate font-semibold text-sm leading-tight">
						{partyTitle(party)}
					</p>
					<p className="mt-0.5 truncate text-muted-foreground text-xs tabular-nums">
						{line}
					</p>
				</div>
				{late ? (
					<ReadyButton
						className="relative h-9 px-3 text-sm max-md:h-9"
						ready={false}
						steamId={steamId}
					/>
				) : (
					<Faces party={party} steamId={steamId} />
				)}
				<ChevronUpIcon
					aria-hidden="true"
					className="pointer-events-none size-4 shrink-0 text-muted-foreground"
				/>
			</section>
			{opened ? (
				<PartyWindow
					anchor={bar}
					onOpenChange={setOpen}
					open={open}
					party={party}
					steamId={steamId}
				/>
			) : null}
		</>
	);
}

/**
 * The player's party on every page (#2202): what it plays, where it stands
 * and who is in it; a press opens the rest. It keeps the player's place, on
 * every device they are signed in on. An invite, a yes or a question arrives
 * as a notification, so a higher count asks again.
 */
export function PartyBar({ unread }: { unread: number }) {
	const queryClient = useQueryClient();
	const { data: me } = useMe();
	const { data } = useParty({ poll: true });
	const seen = useRef(unread);
	useEffect(() => {
		if (unread > seen.current) {
			queryClient.invalidateQueries({ queryKey: PARTY_QUERY_KEY });
		}
		seen.current = unread;
	}, [queryClient, unread]);
	return data?.party ? (
		<Bar
			key={data.party.id}
			party={data.party}
			steamId={me?.profile?.steamId ?? null}
		/>
	) : null;
}

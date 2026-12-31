"use client";

import type {
	MyServerBoost,
	MyServerBoosts,
	SetServerBoostInput,
} from "@hype/contracts/server-boosts";
import { Button } from "@hype/ui/components/button";
import { OptionSelect } from "@hype/ui/components/option-select";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ChevronsUpIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useState } from "react";

import { ConfirmButton, ConfirmDialog } from "@/components/core/confirm-button";
import { errorMessage } from "@/components/core/use-settings";
import { SteamSignInButton } from "@/components/site/steam-sign-in-button";
import { useServerNow } from "@/hooks/use-server-now";
import { api } from "@/lib/api-client";
import { SERVER_BROWSER_KEY, SERVER_DETAIL_KEY } from "@/lib/live/query-keys";
import { toast } from "@/lib/toast";

import { regionName } from "../utils";
import {
	BOOST_SERVER_PARAM,
	BOOSTS_HREF,
	boostServerLabel,
	boostSlotState,
	MY_BOOSTS_KEY,
	PLACE_TEXT,
	SERVER_BOOSTS_KEY,
	takeOffText,
} from "./boosts-model";

const BUTTON = "pointer-coarse:min-h-11 max-sm:flex-1";
const PANEL = "rounded-2xl bg-card p-4 sm:p-5";

interface SlotChange extends SetServerBoostInput {
	slot: number;
}

/** Places, moves or takes off one of the member's boosts. */
function useSetBoost() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: ({ serverId, slot }: SlotChange) =>
			api.put<MyServerBoosts>(`/api/servers/boosts/slots/${slot}`, {
				serverId,
			}),
		onError: (error) => {
			toast.error(errorMessage(error));
			// It may have changed in another tab.
			queryClient.invalidateQueries({ queryKey: SERVER_BOOSTS_KEY });
		},
		onSuccess: (mine, { serverId }) => {
			queryClient.setQueryData(MY_BOOSTS_KEY, mine);
			toast.success(serverId ? "Boost placed" : "Boost taken off");
			for (const queryKey of [
				SERVER_BOOSTS_KEY,
				SERVER_BROWSER_KEY,
				SERVER_DETAIL_KEY,
			]) {
				queryClient.invalidateQueries({ queryKey });
			}
		},
	});
}

type SetBoost = ReturnType<typeof useSetBoost>;

/** Pick a server, then the confirm step with the 7 days in it. */
function PlaceButton({
	boost,
	label,
	picked,
	servers,
	set,
}: {
	boost: MyServerBoost;
	label: string;
	/** The server a "Boost this server" link asked for. */
	picked: string | null;
	servers: MyServerBoosts["servers"];
	set: SetBoost;
}) {
	const start = [picked, boost.server?.id].find((id) =>
		servers.some((server) => server.id === id)
	);
	const [serverId, setServerId] = useState(start ?? "");
	return (
		<ConfirmDialog
			body={
				<OptionSelect
					aria-label="Server"
					className="pointer-coarse:min-h-11 w-full"
					onValueChange={setServerId}
					options={servers.map((server) => ({
						label: boostServerLabel(server, regionName(server.region)),
						value: server.id,
					}))}
					placeholder="Pick a server"
					value={serverId}
				/>
			}
			confirmDisabled={!serverId}
			confirmLabel="Place boost"
			description={PLACE_TEXT}
			onConfirm={() => set.mutate({ serverId, slot: boost.slot })}
			title={`Which server gets boost ${boost.slot}?`}
			trigger={<Button busy={set.isPending} className={BUTTON} size="sm" />}
		>
			{label}
		</ConfirmDialog>
	);
}

function Slot({
	boost,
	mine,
	now,
	picked,
	set,
}: {
	boost: MyServerBoost;
	mine: MyServerBoosts;
	now: number;
	picked: string | null;
	set: SetBoost;
}) {
	const { canPlace, line, placeLabel } = boostSlotState(boost, {
		now,
		plus: mine.plus,
	});
	return (
		<li className="flex flex-col gap-3 rounded-xl bg-tint p-4">
			<div className="flex min-w-0 items-start gap-3">
				<span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-tint-strong">
					<ChevronsUpIcon aria-hidden="true" className="size-5" />
				</span>
				<div className="min-w-0">
					<p className="text-muted-foreground text-xs">
						Boost {boost.slot}
						{boost.server ? `, ${regionName(boost.server.region)}` : null}
					</p>
					{boost.server ? (
						<Link
							className="block truncate font-semibold hover:underline"
							href={`/servers/${boost.server.id}` as Route}
						>
							{boost.server.name}
						</Link>
					) : (
						<p className="font-semibold">Not on a server</p>
					)}
					<p className="text-muted-foreground text-sm" suppressHydrationWarning>
						{line}
					</p>
				</div>
			</div>
			{canPlace || boost.server ? (
				<div className="mt-auto flex flex-wrap gap-2">
					{canPlace ? (
						<PlaceButton
							boost={boost}
							label={placeLabel}
							picked={picked}
							servers={mine.servers}
							set={set}
						/>
					) : null}
					{boost.server ? (
						<ConfirmButton
							busy={set.isPending}
							className={BUTTON}
							confirmLabel="Take it off"
							description={takeOffText(boost, { now, plus: mine.plus })}
							onConfirm={() => set.mutate({ serverId: null, slot: boost.slot })}
							title={`Take your boost off ${boost.server.name}?`}
							variant="outline"
						>
							Take off
						</ConfirmButton>
					) : null}
				</div>
			) : null}
		</li>
	);
}

/** The way to boosts for a visitor, or a player without Titan+. */
function Offer({
	children,
	text,
	title,
}: {
	children: React.ReactNode;
	text: string;
	title: string;
}) {
	return (
		<section
			className={`${PANEL} flex flex-wrap items-center justify-between gap-4`}
		>
			<div className="min-w-0 max-w-prose space-y-1">
				<h2 className="font-semibold text-lg">{title}</h2>
				<p className="text-muted-foreground text-sm">{text}</p>
			</div>
			<div className="flex flex-wrap gap-2 max-sm:w-full">{children}</div>
		</section>
	);
}

const PlusLink = ({
	label,
	quiet = false,
}: {
	label: string;
	quiet?: boolean;
}) => (
	<Button
		className={BUTTON}
		nativeButton={false}
		render={<Link href="/plus" />}
		size="sm"
		variant={quiet ? "secondary" : "plus"}
	>
		{label}
	</Button>
);

/** Signed out: sign in, and see what Titan+ is. */
export function SignedOutBoosts({ picked }: { picked: string | null }) {
	const back = picked
		? `${BOOSTS_HREF}?${BOOST_SERVER_PARAM}=${picked}`
		: BOOSTS_HREF;
	return (
		<Offer
			text="Titan+ members have 2 boosts. Sign in to place yours."
			title="Boost your favorite server"
		>
			<SteamSignInButton callbackURL={back} className={BUTTON} size="sm" />
			<PlusLink label="See Titan+" quiet />
		</Offer>
	);
}

/** The member's two boosts, or the way to them without Titan+. */
export function MyBoosts({
	mine,
	picked,
}: {
	mine: MyServerBoosts;
	picked: string | null;
}) {
	const now = useServerNow(30_000);
	const set = useSetBoost();
	const asleep = mine.boosts.some((boost) => boost.server);
	if (!(mine.plus || asleep)) {
		return (
			<Offer
				text="Titan+ members have 2 boosts and can put them on any of our servers."
				title="Boosts come with Titan+"
			>
				<PlusLink label="Get Titan+" />
			</Offer>
		);
	}
	return (
		<section className={`${PANEL} space-y-4`}>
			<div className="flex flex-wrap items-center justify-between gap-3">
				<div className="min-w-0 space-y-1">
					<h2 className="font-semibold text-lg">Your boosts</h2>
					<p className="text-muted-foreground text-sm">
						{mine.plus
							? "Put them on two servers, or both on one. Boosts on one server add up to its level."
							: "Your Titan+ has ended. Your boosts sleep and come back with it."}
					</p>
				</div>
				{mine.plus ? null : <PlusLink label="Get Titan+" />}
			</div>
			<ul className="grid gap-3 md:grid-cols-2">
				{mine.boosts.map((boost) => (
					<Slot
						boost={boost}
						key={boost.slot}
						mine={mine}
						now={now}
						picked={picked}
						set={set}
					/>
				))}
			</ul>
		</section>
	);
}

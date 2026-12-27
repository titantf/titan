"use client";

// Who a report is about, with a link to their staff page, a Ban button and
// the bans given from this report (#2066): on the report's card and page. The
// ban window opens at once only for a certain player (a Steam ID, a profile
// link, the writer of the content). For a typed name staff pick the player
// first, so nobody is banned on a guess. The API checks the role again.
import { hasRole } from "@hype/auth/role-rank";
import type {
	ReportBan,
	Reported,
	ReportedPlayer,
} from "@hype/contracts/admin-report-player";
import type { ReportDetail } from "@hype/contracts/admin-reports";
import { Button } from "@hype/ui/components/button";
import { BanIcon } from "lucide-react";
import dynamic from "next/dynamic";
import { useState } from "react";

import { Person } from "@/components/admin/kit/person";
import { StaffTime } from "@/components/admin/kit/staff-time";
import { RolePill, StatusPill } from "@/components/admin/kit/status-pill";
import { Panel, PanelTitle } from "@/components/admin/kit/surface";
import { banState } from "@/components/admin/people/ban-state";
import type { Viewer } from "@/components/admin/people/player-actions";
import {
	isAllServers,
	scopeText,
} from "@/components/admin/people/server-scope";
import { useServerChoices } from "@/components/admin/people/use-server-choices";
import { useMe } from "@/hooks/use-me";

import { blockedReason } from "./ban-blocked";
import { banReasonOf } from "./report-text";

// The two windows bring a search and a form, so they load on the first Ban.
const BanDialog = dynamic(
	() => import("@/components/admin/ban-dialog").then((m) => m.BanDialog),
	{ ssr: false }
);
const PickReported = dynamic(
	() => import("./pick-reported").then((m) => m.PickReported),
	{ ssr: false }
);

/** How the site knows the player, or what staff have to do. */
function matchHint({ match, players, typed }: Reported): string {
	switch (match) {
		case "certain":
			return "Known from the report itself";
		case "name":
			return "Found by the typed name. Check that it is the right player.";
		case "unsure":
			return players.length === 1
				? "This player may fit. Check that it is the right one."
				: `${players.length} players fit. Pick the right one before a ban.`;
		default:
			return typed
				? `The report names "${typed}". Nobody on the site fits.`
				: "The report does not say which player it is about.";
	}
}

function PlayerLine({ player }: { player: ReportedPlayer }) {
	return (
		<span className="flex flex-wrap items-center gap-2">
			<Person
				avatar={player.avatar}
				id={player.id}
				name={player.name || "No name"}
				steamId={player.steamId}
				sub={player.steamId}
			/>
			{player.role === "user" ? null : <RolePill role={player.role} />}
			{player.banned ? <StatusPill tone="bad">Banned</StatusPill> : null}
		</span>
	);
}

/** The Ban button with its windows; nothing for staff who may not ban. */
function BanReported({
	onDone,
	report,
	reported,
	viewer,
}: {
	onDone: () => void;
	report: ReportDetail;
	reported: Reported;
	viewer: Viewer;
}) {
	/** Null until the first time, so its window is not loaded before. */
	const [picking, setPicking] = useState<boolean | null>(null);
	const [target, setTarget] = useState<ReportedPlayer | null>(null);
	const certain =
		reported.match === "certain" ? (reported.players[0] ?? null) : null;
	const allowed = certain
		? blockedReason(certain, viewer) === null
		: hasRole(viewer.role, "mod");
	// Kept while a window is open: the last ban can end the right to give one.
	if (!(allowed || target)) {
		return null;
	}
	return (
		<>
			{allowed ? (
				<Button
					className="pointer-coarse:h-11 max-sm:h-11"
					onClick={() => (certain ? setTarget(certain) : setPicking(true))}
					size="sm"
					variant="destructive"
				>
					<BanIcon /> {!certain && report.bans?.length ? "Ban another" : "Ban"}
				</Button>
			) : null}
			{picking === null ? null : (
				<PickReported
					onOpenChange={setPicking}
					onPick={(player) => {
						setPicking(false);
						setTarget(player);
					}}
					open={picking}
					reported={reported}
					viewer={viewer}
				/>
			)}
			{target ? (
				<BanDialog
					key={target.id}
					onDone={onDone}
					onOpenChange={(open) => {
						if (!open) {
							setTarget(null);
						}
					}}
					open
					player={target}
					reason={banReasonOf(report)}
					reportNumber={report.number}
					userId={target.id}
				/>
			) : null}
		</>
	);
}

function ReportBans({ bans }: { bans: ReportBan[] }) {
	// Names for scoped rows; no request when every ban covers all servers.
	const choices = useServerChoices(bans.some((b) => !isAllServers(b.servers)));
	return (
		<div className="space-y-2">
			<h3 className="font-medium text-sm">Banned from this report</h3>
			<ul className="space-y-1.5">
				{bans.map((ban) => {
					const state = banState(ban);
					return (
						<li
							className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 rounded-lg bg-tint p-3 text-sm"
							key={ban.id}
						>
							<div className="min-w-0 space-y-1">
								{ban.player ? (
									<Person
										avatar={ban.player.avatar}
										id={ban.player.id}
										name={ban.player.name || "No name"}
										size="sm"
										steamId={ban.player.steamId}
									/>
								) : (
									<p className="text-muted-foreground">Account deleted</p>
								)}
								<p className="break-words">{ban.reason}</p>
								<p className="text-muted-foreground text-xs">
									{scopeText(ban.servers, choices.data)}
									{ban.by ? `, by ${ban.by.name}` : null}
								</p>
							</div>
							<div className="flex items-center gap-3">
								<StatusPill tone={state.tone}>{state.label}</StatusPill>
								<StaffTime date={ban.createdAt} />
							</div>
						</li>
					);
				})}
			</ul>
		</div>
	);
}

/** The reported player and the bans given from this report. */
export function ReportedPlayerPanel({
	onChanged,
	report,
}: {
	/** After a ban: load the report again. */
	onChanged: () => void;
	report: ReportDetail;
}) {
	const { data: me } = useMe();
	const { bans = [], reported } = report;
	// Older API builds send neither; a post of the site itself has no player.
	if (!reported && bans.length === 0) {
		return null;
	}
	const viewer = me ? { id: me.user.id, role: me.user.role } : null;
	return (
		<Panel aria-label="Reported player" className="space-y-4">
			<PanelTitle
				actions={
					reported && viewer ? (
						<BanReported
							onDone={onChanged}
							report={report}
							reported={reported}
							viewer={viewer}
						/>
					) : null
				}
				hint={reported ? matchHint(reported) : null}
				title="Reported player"
			/>
			{reported?.players.length ? (
				<ul className="grid gap-3">
					{reported.players.map((player) => (
						<li key={player.id}>
							<PlayerLine player={player} />
						</li>
					))}
				</ul>
			) : null}
			{bans.length > 0 ? <ReportBans bans={bans} /> : null}
		</Panel>
	);
}

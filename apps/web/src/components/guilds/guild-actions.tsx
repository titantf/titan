"use client";

import type { GuildDetail } from "@hype/contracts/guilds";
import { guildCan } from "@hype/contracts/guilds-limits";
import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
	AlertDialogTrigger,
} from "@hype/ui/components/alert-dialog";
import { Button } from "@hype/ui/components/button";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { type ReactNode, useState } from "react";

import { joinState, leaveText } from "@/components/guilds-hq/join/join-state";
import { SteamSignInButton } from "@/components/site/steam-sign-in-button";
import { api } from "@/lib/api-client";

import { useGuildAction } from "./use-guild-action";
import { useJoinGuild } from "./use-join-guild";

/*
 * Invite, settings and the staff tools are for a few viewers only, so each
 * is a chunk of its own (still rendered on the server): the guild page's
 * first load stays inside the bundle budget.
 */
const InviteDialog = dynamic(
	() => import("./invite-dialog").then((m) => m.InviteDialog),
	// A boundary of its own: the page stays while this loads (#2081).
	{ loading: () => null }
);
const SettingsDialog = dynamic(
	() => import("./guild-dialogs").then((m) => m.SettingsDialog),
	{ loading: () => null }
);
const StaffRename = dynamic(
	() => import("./guild-staff-actions").then((m) => m.StaffRename),
	{ loading: () => null }
);
const StaffNewOwner = dynamic(
	() => import("./guild-staff-actions").then((m) => m.StaffNewOwner),
	{ loading: () => null }
);
const StaffDisband = dynamic(
	() => import("./guild-staff-actions").then((m) => m.StaffDisband),
	{ loading: () => null }
);

type Detail = GuildDetail;

const base = (tag: string) => `/api/guilds/${encodeURIComponent(tag)}`;

/** Confirm step for leave / disband (one wording pattern). */
function Confirm({
	action,
	children,
	description,
	destructive = false,
	onConfirm,
	title,
}: {
	action: string;
	children: ReactNode;
	description: ReactNode;
	destructive?: boolean;
	onConfirm: () => void;
	title: string;
}) {
	const [open, setOpen] = useState(false);
	return (
		<AlertDialog onOpenChange={setOpen} open={open}>
			<AlertDialogTrigger
				render={
					<Button size="sm" variant={destructive ? "destructive" : "outline"} />
				}
			>
				{children}
			</AlertDialogTrigger>
			<AlertDialogContent>
				<AlertDialogHeader>
					<AlertDialogTitle>{title}</AlertDialogTitle>
					<AlertDialogDescription>{description}</AlertDialogDescription>
				</AlertDialogHeader>
				<AlertDialogFooter>
					<AlertDialogCancel>Cancel</AlertDialogCancel>
					<AlertDialogAction
						onClick={() => {
							setOpen(false);
							onConfirm();
						}}
						variant={destructive ? "destructive" : "default"}
					>
						{action}
					</AlertDialogAction>
				</AlertDialogFooter>
			</AlertDialogContent>
		</AlertDialog>
	);
}

/** Join / accept / request / withdraw for a signed-in player in no guild. */
function JoinButtons({ detail }: { detail: Detail }) {
	const { guild, viewer } = detail;
	const { tag } = guild;
	const state = joinState(guild.joinMode, viewer.pending);
	const join = useJoinGuild(tag);
	const withdraw = useGuildAction(() => api.delete(`${base(tag)}/pending`), {
		success:
			viewer.pending === "invite" ? "Invite declined." : "Request withdrawn.",
	});
	const full = guild.memberCount >= guild.memberCap;
	// A greyed out button alone does not say why.
	const fullNote = full ? (
		<p className="self-center text-muted-foreground text-xs">
			Every seat is taken right now.
		</p>
	) : null;
	if (viewer.pending === "invite") {
		return (
			<>
				<Button
					busy={join.isPending}
					disabled={full}
					onClick={() => join.mutate()}
					size="sm"
				>
					Accept invite
				</Button>
				<Button
					busy={withdraw.isPending}
					onClick={() => withdraw.mutate()}
					size="sm"
					variant="outline"
				>
					Decline
				</Button>
				{fullNote}
			</>
		);
	}
	return (
		<>
			{state === "join" || state === "ask" ? (
				<>
					<Button
						busy={join.isPending}
						disabled={full}
						onClick={() => join.mutate()}
						size="sm"
					>
						{state === "join" ? "Join" : "Ask to join"}
					</Button>
					{fullNote}
				</>
			) : null}
			{viewer.pending === "request" ? (
				<Button
					busy={withdraw.isPending}
					onClick={() => withdraw.mutate()}
					size="sm"
					variant="outline"
				>
					Withdraw request
				</Button>
			) : null}
		</>
	);
}

/** Header buttons of a guild page; what shows follows the viewer's rank and role. */
export function GuildActions({ detail }: { detail: Detail }) {
	const router = useRouter();
	const { guild, viewer } = detail;
	const { tag } = guild;
	const leave = useGuildAction(() => api.post(`${base(tag)}/leave`), {
		running: `Leaving [${tag}]`,
		success: `You left [${tag}].`,
	});
	const disband = useGuildAction(() => api.delete(base(tag)), {
		onDone: () => router.replace("/guilds"),
		running: "Disbanding the guild",
		success: "Guild disbanded.",
	});

	const buttons: ReactNode[] = [];
	if (!viewer.signedIn) {
		buttons.push(<SteamSignInButton key="sign-in" />);
	}
	if (viewer.canJoin) {
		buttons.push(<JoinButtons detail={detail} key="join" />);
	}
	if (guildCan(viewer.rank, "invite")) {
		buttons.push(<InviteDialog key="invite" tag={tag} />);
	}
	if (guildCan(viewer.rank, "edit") || viewer.staff.manage) {
		buttons.push(<SettingsDialog detail={detail} key="settings" />);
	}
	if (guildCan(viewer.rank, "leave")) {
		buttons.push(
			<Confirm
				action="Leave"
				description={leaveText(guild.joinMode)}
				key="leave"
				onConfirm={() => leave.mutate()}
				title={`Leave [${tag}]?`}
			>
				Leave
			</Confirm>
		);
	}
	if (guildCan(viewer.rank, "disband")) {
		buttons.push(
			<Confirm
				action="Disband"
				description="Every member is removed and the tag is freed. Farm land the guild paid for goes too, with the crop still growing on it, and nothing is paid back. This cannot be undone."
				destructive
				key="disband"
				onConfirm={() => disband.mutate()}
				title={`Disband [${tag}]?`}
			>
				Disband
			</Confirm>
		);
	}
	if (viewer.staff.rename) {
		buttons.push(<StaffRename detail={detail} key="staff-rename" />);
	}
	if (viewer.staff.disband) {
		buttons.push(<StaffNewOwner detail={detail} key="staff-owner" />);
		buttons.push(<StaffDisband detail={detail} key="staff-disband" />);
	}
	if (buttons.length === 0) {
		return null;
	}
	return <div className="flex flex-wrap gap-2">{buttons}</div>;
}

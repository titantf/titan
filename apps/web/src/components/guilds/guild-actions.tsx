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
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { useState } from "react";

import { SteamSignInButton } from "@/components/site/steam-sign-in-button";
import { api } from "@/lib/api-client";

import { InviteDialog, SettingsDialog } from "./guild-dialogs";
import { StaffDisband, StaffRename } from "./guild-staff-actions";
import { useGuildAction } from "./use-guild-action";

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
	const join = useGuildAction(
		() => api.post<{ status: "joined" | "requested" }>(`${base(tag)}/join`),
		{
			success:
				viewer.pending === "invite" || guild.joinMode === "open"
					? `Welcome to [${tag}].`
					: "Request sent. An officer will answer it.",
		}
	);
	const withdraw = useGuildAction(() => api.delete(`${base(tag)}/pending`), {
		success:
			viewer.pending === "invite" ? "Invite declined." : "Request withdrawn.",
	});
	const full = guild.memberCount >= guild.memberCap;
	if (viewer.pending === "invite") {
		return (
			<>
				<Button
					disabled={join.isPending || full}
					onClick={() => join.mutate()}
					size="sm"
				>
					Accept invite
				</Button>
				<Button
					disabled={withdraw.isPending}
					onClick={() => withdraw.mutate()}
					size="sm"
					variant="outline"
				>
					Decline
				</Button>
			</>
		);
	}
	if (viewer.pending === "request") {
		return (
			<Button
				disabled={withdraw.isPending}
				onClick={() => withdraw.mutate()}
				size="sm"
				variant="outline"
			>
				Withdraw request
			</Button>
		);
	}
	if (guild.joinMode === "invite") {
		return null;
	}
	return (
		<Button
			disabled={join.isPending || full}
			onClick={() => join.mutate()}
			size="sm"
		>
			{guild.joinMode === "open" ? "Join" : "Ask to join"}
		</Button>
	);
}

/** Header buttons of a guild page; what shows follows the viewer's rank. */
export function GuildActions({ detail }: { detail: Detail }) {
	const router = useRouter();
	const { guild, viewer } = detail;
	const { tag } = guild;
	const leave = useGuildAction(() => api.post(`${base(tag)}/leave`), {
		success: `You left [${tag}].`,
	});
	const disband = useGuildAction(() => api.delete(base(tag)), {
		onDone: () => router.replace("/guilds"),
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
	if (guildCan(viewer.rank, "edit")) {
		buttons.push(<SettingsDialog detail={detail} key="settings" />);
	}
	if (guildCan(viewer.rank, "leave")) {
		buttons.push(
			<Confirm
				action="Leave"
				description="You can only come back if the guild lets you in again."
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
				description="Every member is removed and the tag is freed. This cannot be undone."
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
		buttons.push(<StaffDisband detail={detail} key="staff-disband" />);
	}
	if (buttons.length === 0) {
		return null;
	}
	return <div className="flex flex-wrap gap-2">{buttons}</div>;
}

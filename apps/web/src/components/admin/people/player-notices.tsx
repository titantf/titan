"use client";

import type { AdminUserDetail } from "@hype/contracts/admin";
import type { ReactNode } from "react";

import { StaffTime } from "@/components/admin/kit/staff-time";

import { scopeText } from "./server-scope";
import { useServerChoices } from "./use-server-choices";

function BanBox({
	reason,
	title,
}: {
	reason?: string | null;
	title: ReactNode;
}) {
	return (
		<div className="rounded-xl bg-destructive/12 p-4 text-sm" role="status">
			<p className="font-semibold text-destructive">{title}</p>
			<p className="mt-1 break-words">
				{reason ? `Reason: ${reason}` : "No reason was given."}
			</p>
		</div>
	);
}

/** The ban that runs now, website or game only, with its reason. */
export function BanNotice({ data }: { data: AdminUserDetail }) {
	const { serverBan, user } = data;
	const choices = useServerChoices(!user.banned && !!serverBan);
	// The lock of a move (#246) is stored as a ban; its own notice explains it.
	if (data.accountMove?.locked) {
		return null;
	}
	if (user.banned) {
		return (
			<BanBox
				reason={user.banReason}
				title={
					user.banExpires ? (
						<>
							Banned until{" "}
							<StaffTime date={user.banExpires} line relative={false} />
						</>
					) : (
						"Banned for good"
					)
				}
			/>
		);
	}
	if (!serverBan) {
		return null;
	}
	const where = scopeText(serverBan.servers, choices.data).toLowerCase();
	return (
		<BanBox
			reason={serverBan.reason}
			title={
				serverBan.expiresAt ? (
					<>
						Banned on {where} until{" "}
						<StaffTime date={serverBan.expiresAt} line relative={false} />
					</>
				) : (
					`Banned on ${where} for good`
				)
			}
		/>
	);
}

/** Shown while staff leave the account out of the season standings (#753). */
export function SeasonExcludedNotice({
	user,
}: {
	user: AdminUserDetail["user"];
}) {
	if (!user.seasonExcluded) {
		return null;
	}
	return (
		<div className="rounded-xl bg-muted p-4 text-sm" role="status">
			<p className="font-semibold">Left out of season standings and rewards</p>
			<p className="mt-1 break-words text-muted-foreground">
				{user.seasonExcludedReason
					? `Reason: ${user.seasonExcludedReason}`
					: "No reason was given."}{" "}
				Season XP and level are kept.
			</p>
		</div>
	);
}

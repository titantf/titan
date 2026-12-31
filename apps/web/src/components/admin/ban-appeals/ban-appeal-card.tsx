"use client";

import type { AdminBanAppealRow } from "@hype/contracts/admin-ban-appeals";
import {
	BAN_APPEAL_STATUS_TEXT,
	isOpenBanAppeal,
} from "@hype/contracts/ban-appeal";
import type { Route } from "next";
import Link from "next/link";

import { CASE_LINK, CaseCard } from "@/components/admin/kit/case-card";
import { StatusPill } from "@/components/admin/kit/status-pill";
import { RelativeTime } from "@/components/site/relative-time";

import { AppealBody } from "./ban-appeal-body";
import { STATUS_TONE } from "./ban-appeal-text";
import { banAppealQuery } from "./use-ban-appeals";

/** Where the appeal stands, and whether the player waits for an answer. */
export function AppealPills({ appeal }: { appeal: AdminBanAppealRow }) {
	return (
		<span className="flex flex-wrap items-center gap-2">
			<StatusPill tone={STATUS_TONE[appeal.status]}>
				{BAN_APPEAL_STATUS_TEXT[appeal.status]}
			</StatusPill>
			{appeal.waiting ? (
				<StatusPill dot tone="wait">
					Needs answer
				</StatusPill>
			) : null}
		</span>
	);
}

/** An appeal in the list: an open one in full, a decided one folded. */
export function AppealCard({
	root,
	row,
}: {
	root: boolean;
	row: AdminBanAppealRow;
}) {
	const folded = !isOpenBanAppeal(row.status);
	return (
		<CaseCard
			errorTitle="Couldn't load this appeal"
			folded={folded}
			head={(detail) => (
				<Head appeal={detail ?? row} brief={folded && detail === undefined} />
			)}
			query={banAppealQuery(row.number)}
		>
			{(detail) => <AppealBody appeal={detail} root={root} />}
		</CaseCard>
	);
}

/** `brief`: the ban in one line, while the case of a decided appeal is folded. */
function Head({
	appeal,
	brief,
}: {
	appeal: AdminBanAppealRow;
	brief: boolean;
}) {
	const { ban, createdAt, number, player } = appeal;
	return (
		<div className="grid min-w-0 gap-3">
			<AppealPills appeal={appeal} />
			<h2 className="break-words font-semibold text-lg leading-tight">
				<Link
					className={CASE_LINK}
					href={`/admin/ban-appeals/${number}` as Route}
				>
					Ban appeal #{number} of {player.name}
				</Link>
			</h2>
			{brief ? (
				<p className="truncate text-sm">
					{ban
						? `${ban.reason || "No reason given"} · ${ban.length}`
						: "Ban not recorded"}
				</p>
			) : null}
			<p className="text-muted-foreground text-xs">
				<RelativeTime date={createdAt} prefix="Sent" withTitle />
			</p>
		</div>
	);
}

"use client";

// What staff check before they decide a ban appeal (/admin/ban-appeals,
// #1629): the ban, and the player's other bans and appeals.
import type {
	AdminBanAppealDetail,
	AppealBan,
} from "@hype/contracts/admin-ban-appeals";
import { BAN_APPEAL_STATUS_TEXT } from "@hype/contracts/ban-appeal";
import type { Route } from "next";
import Link from "next/link";

import {
	CASE_LINK,
	CaseSection,
	FoldSection,
} from "@/components/admin/kit/case-card";
import { Fact } from "@/components/admin/kit/fact";
import { Person } from "@/components/admin/kit/person";
import { StaffTime } from "@/components/admin/kit/staff-time";
import { StatusPill } from "@/components/admin/kit/status-pill";

import { STATUS_TONE } from "./ban-appeal-text";

function BanEnds({ ban }: { ban: AppealBan }) {
	if (ban.revokedAt) {
		return (
			<>
				Lifted <StaffTime date={ban.revokedAt} line relative={false} />
			</>
		);
	}
	return ban.expiresAt ? (
		<StaffTime date={ban.expiresAt} line relative={false} />
	) : (
		"Never"
	);
}

/** The ban the appeal is about, and the one that holds now if it changed. */
export function TheBan({ appeal }: { appeal: AdminBanAppealDetail }) {
	const { currentBan, player } = appeal;
	const who = (
		<Person
			avatar={player.avatar}
			id={player.id}
			name={player.name}
			steamId={player.steamId}
			sub={player.steamId}
		/>
	);
	const ban = appeal.ban ?? currentBan;
	if (!ban) {
		return (
			<CaseSection
				hint="The player is not banned, and the ban was not recorded with the appeal."
				title="The ban"
			>
				{who}
			</CaseSection>
		);
	}
	const changed =
		currentBan !== null &&
		(currentBan.id !== ban.id || currentBan.expiresAt !== ban.expiresAt);
	return (
		<CaseSection
			actions={
				<StatusPill tone={currentBan ? "bad" : "good"}>
					{currentBan ? "Banned now" : "Not banned now"}
				</StatusPill>
			}
			title="The ban"
		>
			{who}
			<dl className="grid gap-3 text-sm">
				<Fact label="Reason">{ban.reason || "No reason given"}</Fact>
				<Fact label="Length">{ban.length}</Fact>
				<Fact label="Banned by">{ban.bannedBy?.name ?? "The site"}</Fact>
				{ban.issuedAt ? (
					<Fact label="Given">
						<StaffTime date={ban.issuedAt} line relative={false} />
					</Fact>
				) : null}
				<Fact label="Ends">
					<BanEnds ban={ban} />
				</Fact>
				<Fact label="Where">{ban.scope}</Fact>
				{changed && currentBan ? (
					<Fact label="Ban now">
						{currentBan.reason || "No reason given"} · {currentBan.length} ·
						ends: <BanEnds ban={currentBan} />
					</Fact>
				) : null}
			</dl>
		</CaseSection>
	);
}

/** The player's other appeals and every ban they had. */
export function PlayerHistory({ appeal }: { appeal: AdminBanAppealDetail }) {
	return (
		<div className="grid min-w-0 gap-1">
			<FoldSection title={`Other appeals (${appeal.earlier.length})`}>
				{appeal.earlier.length === 0 ? (
					<p className="text-muted-foreground text-sm">None</p>
				) : (
					<ul className="grid gap-2 text-sm">
						{appeal.earlier.map((a) => (
							<li
								className="flex flex-wrap items-center gap-x-3 gap-y-1"
								key={a.number}
							>
								<Link
									className={`${CASE_LINK} font-medium`}
									href={`/admin/ban-appeals/${a.number}` as Route}
								>
									Appeal #{a.number}
								</Link>
								<StatusPill tone={STATUS_TONE[a.status]}>
									{BAN_APPEAL_STATUS_TEXT[a.status]}
								</StatusPill>
								<StaffTime
									className="text-muted-foreground"
									date={a.createdAt}
									dateOnly
									line
									relative={false}
								/>
							</li>
						))}
					</ul>
				)}
			</FoldSection>
			<FoldSection title={`Every ban (${appeal.bans.length})`}>
				{appeal.bans.length === 0 ? (
					<p className="text-muted-foreground text-sm">None on record</p>
				) : (
					<ul className="grid gap-3 text-sm">
						{appeal.bans.map((ban, i) => (
							<li className="min-w-0" key={ban.id ?? `old-${i}`}>
								<p className="break-words">{ban.reason || "No reason given"}</p>
								<p className="text-muted-foreground text-xs">
									{ban.length} · by {ban.bannedBy?.name ?? "the site"}
									{ban.issuedAt ? (
										<>
											{" · "}
											<StaffTime
												date={ban.issuedAt}
												dateOnly
												line
												relative={false}
											/>
										</>
									) : null}
									{ban.revokedAt ? (
										<>
											{" · lifted "}
											<StaffTime
												date={ban.revokedAt}
												dateOnly
												line
												relative={false}
											/>
										</>
									) : null}
								</p>
							</li>
						))}
					</ul>
				)}
			</FoldSection>
		</div>
	);
}

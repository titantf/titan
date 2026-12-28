"use client";

// An open report, ready to read and answer in the list (#2002). What it is
// about loads when the card comes on screen. A private message loads only when
// staff ask for it: that they read it goes in the staff log.
import type { ReportRow } from "@hype/contracts/admin-reports";
import { ticketCategoryLabel } from "@hype/contracts/support";
import { Button } from "@hype/ui/components/button";
import { Skeleton } from "@hype/ui/components/skeleton";
import dynamic from "next/dynamic";
import Link from "next/link";
import { type ReactNode, useState } from "react";

import {
	statusTone,
	statusWords,
} from "@/components/admin/bug-reports/bug-report-text";
import { CASE_LINK } from "@/components/admin/kit/case-card";
import { Person } from "@/components/admin/kit/person";
import { StatusPill } from "@/components/admin/kit/status-pill";
import { Panel } from "@/components/admin/kit/surface";
import { useSeen } from "@/components/admin/kit/use-seen";
import { RelativeTime } from "@/components/site/relative-time";

import { aboutWords, isMessageReport, reportHref } from "./report-text";

const loading = () => <Skeleton className="h-80 rounded-xl" />;

/* The staff actions and the conversation: not in the list's code. */
const ReportBody = dynamic(
	() => import("./report-body").then((m) => m.ReportBody),
	{ loading }
);

export function ReportCard({
	row,
	viewerId,
}: {
	row: ReportRow;
	viewerId: string;
}) {
	const { ref, seen } = useSeen<HTMLDivElement>();
	const [asked, setAsked] = useState(false);
	const isMessage = isMessageReport(row.about);
	const body = (): ReactNode => {
		if (isMessage && !asked) {
			return (
				<div className="grid justify-items-start gap-3 rounded-lg bg-tint p-4 text-sm">
					<p>
						This is about a private conversation. That you read it is written in
						the staff log.
					</p>
					<Button className="max-sm:h-11" onClick={() => setAsked(true)}>
						Read the message
					</Button>
				</div>
			);
		}
		return seen ? <ReportBody row={row} viewerId={viewerId} /> : loading();
	};
	return (
		<div ref={ref}>
			<Panel className="grid gap-5">
				<Head row={row} />
				{body()}
			</Panel>
		</div>
	);
}

/** What was reported, by whom, and how long it waits. */
function Head({ row }: { row: ReportRow }) {
	const { reporter } = row;
	return (
		<div className="grid min-w-0 gap-3">
			<div className="flex flex-wrap items-center gap-2">
				<StatusPill tone={statusTone(row.status)}>
					{statusWords(row.status)}
				</StatusPill>
				<StatusPill tone="neutral">
					{ticketCategoryLabel(row.category)}
				</StatusPill>
			</div>
			<h2 className="break-words font-semibold text-lg leading-tight">
				<Link className={CASE_LINK} href={reportHref(row.number)}>
					<span className="text-muted-foreground tabular-nums">
						#{row.number}
					</span>{" "}
					{row.subject}
				</Link>
			</h2>
			<div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-muted-foreground text-xs">
				<Person
					avatar={reporter.avatar}
					className="text-foreground text-sm"
					id={reporter.id}
					name={reporter.name}
					size="sm"
					steamId={reporter.steamId}
				/>
				<RelativeTime date={row.createdAt} prefix="Reported" withTitle />
				{row.lastReplyAt ? (
					<RelativeTime date={row.lastReplyAt} prefix="Last reply" withTitle />
				) : null}
				<span className="break-words">
					About: {aboutWords(row.about) ?? "not named"}
				</span>
			</div>
		</div>
	);
}

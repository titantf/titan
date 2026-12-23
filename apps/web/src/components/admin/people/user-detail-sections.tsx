"use client";

import type {
	AdminUserDetail,
	BanHistoryRow,
	ServerLogStatus,
} from "@hype/contracts/admin";
import { Button } from "@hype/ui/components/button";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@hype/ui/components/table";
import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

import { StaffTime } from "@/components/admin/kit/staff-time";
import { StatusPill, type Tone } from "@/components/admin/kit/status-pill";
import { Panel, PanelTitle } from "@/components/admin/kit/surface";
import { formatCredits, formatNumber } from "@/lib/format";
import { formatViewerDate } from "@/lib/utc";

import { isAllServers, scopeText } from "./server-scope";
import { useServerChoices } from "./server-scope-picker";

type Detail = AdminUserDetail;

const CURRENCY_LABEL: Record<string, string> = {
	credits: "Credits",
	gems: "Gems",
	luckycoins: "Lucky coins",
};

export const currencyLabel = (currency: string) =>
	CURRENCY_LABEL[currency] ?? currency;

export const formatBalance = (currency: string, amount: number) =>
	currency === "credits" ? formatCredits(amount) : formatNumber(amount);

/** A panel whose body reaches the edges (table or list), with a padded title. */
function ListPanel({
	title,
	hint,
	empty,
	actions,
	children,
}: {
	title: string;
	hint: string;
	/** Shown instead of the body when there is nothing to list. */
	empty: string | null;
	actions?: ReactNode;
	children: ReactNode;
}) {
	return (
		<Panel flush>
			<PanelTitle
				actions={actions}
				className="p-4 md:px-5"
				hint={hint}
				title={title}
			/>
			{empty ? (
				<p className="px-4 pb-5 text-muted-foreground text-sm md:px-5">
					{empty}
				</p>
			) : (
				children
			)}
		</Panel>
	);
}

export function LedgerPanel({
	data,
	fullLedger,
}: {
	data: Detail;
	/** The whole ledger page, for staff who may open it. */
	fullLedger?: string;
}) {
	return (
		<ListPanel
			actions={
				fullLedger ? (
					<Button
						nativeButton={false}
						render={<Link href={fullLedger as Route} />}
						size="sm"
						variant="outline"
					>
						Full ledger
					</Button>
				) : null
			}
			empty={data.ledger.length === 0 ? "No balance changes yet." : null}
			hint="The last 25 balance changes"
			title="Ledger"
		>
			<Table aria-label="Ledger">
				<TableHeader>
					<TableRow>
						<TableHead className="pl-4 md:pl-5">When</TableHead>
						<TableHead>Reason</TableHead>
						<TableHead className="text-right">Change</TableHead>
						<TableHead className="hidden pr-4 text-right sm:table-cell md:pr-5">
							Balance after
						</TableHead>
					</TableRow>
				</TableHeader>
				<TableBody>
					{data.ledger.map((e) => (
						<TableRow key={e.id}>
							<TableCell className="pl-4 md:pl-5">
								<StaffTime date={e.createdAt} />
							</TableCell>
							<TableCell className="max-w-72 whitespace-normal">
								<span className="block break-words">{e.reason}</span>
								{e.meta?.note ? (
									<span className="block break-words text-muted-foreground text-xs">
										{e.meta.note}
									</span>
								) : null}
							</TableCell>
							<TableCell
								className={cn(
									"text-right font-medium tabular-nums",
									e.delta < 0 ? "text-destructive" : "text-success"
								)}
							>
								{e.delta > 0 ? "+" : "−"}
								{formatBalance(e.currency, Math.abs(e.delta))}
								<span className="block font-normal text-muted-foreground text-xs">
									{currencyLabel(e.currency)}
								</span>
							</TableCell>
							<TableCell className="hidden pr-4 text-right tabular-nums sm:table-cell md:pr-5">
								{formatBalance(e.currency, e.balanceAfter)}
							</TableCell>
						</TableRow>
					))}
				</TableBody>
			</Table>
		</ListPanel>
	);
}

function banState(b: BanHistoryRow): { label: string; tone: Tone } {
	if (b.revokedAt) {
		return {
			label: `Lifted ${formatViewerDate(b.revokedAt)}`,
			tone: "neutral",
		};
	}
	if (b.permanent) {
		return { label: "For good", tone: "bad" };
	}
	return b.expiresAt && new Date(b.expiresAt).getTime() > Date.now()
		? { label: `Until ${formatViewerDate(b.expiresAt)}`, tone: "bad" }
		: { label: "Expired", tone: "neutral" };
}

const ROWS = "space-y-1.5 px-2 pb-2 md:px-3 md:pb-3";
const ROW = "rounded-lg bg-tint p-3";

export function BanHistoryPanel({ data }: { data: Detail }) {
	const bans = data.bans ?? [];
	// Names for scoped rows; no request when every ban covers all servers.
	const choices = useServerChoices(bans.some((b) => !isAllServers(b.servers)));
	return (
		<ListPanel
			empty={bans.length === 0 ? "No bans on record." : null}
			hint="Website and in-game bans, newest first"
			title="Ban history"
		>
			<ul className={ROWS}>
				{bans.map((b) => {
					const state = banState(b);
					return (
						<li
							className={cn(
								ROW,
								"flex flex-wrap items-start justify-between gap-x-4 gap-y-2"
							)}
							key={b.id}
						>
							<div className="min-w-0 space-y-1">
								<p className="break-words">{b.reason || "No reason given"}</p>
								<p className="text-muted-foreground text-xs tabular-nums">
									Ban ID {b.legacyId ?? b.id},{" "}
									{scopeText(b.servers, choices.data).toLowerCase()}
								</p>
							</div>
							<div className="flex items-center gap-3 text-sm">
								<StatusPill tone={state.tone}>{state.label}</StatusPill>
								<StaffTime date={b.createdAt} />
							</div>
						</li>
					);
				})}
			</ul>
		</ListPanel>
	);
}

export function SessionsPanel({ data }: { data: Detail }) {
	return (
		<ListPanel
			empty={data.sessions.length === 0 ? "Not signed in anywhere." : null}
			hint={
				data.sessionDetails
					? "Where the player is signed in now"
					: "Where the player is signed in now. Device and IP address are shown to admins, for players below their own role."
			}
			title="Sessions"
		>
			<ul className={ROWS}>
				{data.sessions.map((s) => (
					<li
						className={cn(
							ROW,
							"flex flex-wrap items-center justify-between gap-x-4 gap-y-2"
						)}
						key={s.id}
					>
						<div className="min-w-0 space-y-1">
							<p className="break-words">
								{data.sessionDetails
									? s.userAgent || "Unknown device"
									: s.country || "Unknown country"}
							</p>
							{data.sessionDetails ? (
								<p className="text-muted-foreground text-xs tabular-nums">
									{[s.ipAddress || "No IP address", s.country]
										.filter(Boolean)
										.join(" · ")}
								</p>
							) : null}
						</div>
						<div className="flex items-center gap-3 text-sm">
							{s.impersonatedBy ? (
								<StatusPill tone="wait">Impersonated</StatusPill>
							) : null}
							<StaffTime date={s.createdAt} />
						</div>
					</li>
				))}
			</ul>
		</ListPanel>
	);
}

const LOG_STATUS: Partial<
	Record<ServerLogStatus, { label: string; tone: Tone }>
> = {
	not_accepted: { label: "Not accepted", tone: "bad" },
	optional: { label: "Follow up optional", tone: "neutral" },
	rejected: { label: "Rejected", tone: "bad" },
	required: { label: "Follow up required", tone: "wait" },
	submitted: { label: "Follow up sent", tone: "accent" },
};

/** What this player did as staff. Left out for players who never acted as staff. */
export function StaffActivityPanel({ data }: { data: Detail }) {
	if (data.logs.length === 0) {
		return null;
	}
	return (
		<ListPanel
			empty={null}
			hint="The last 10 staff actions this player logged"
			title="Staff activity"
		>
			<ul className={ROWS}>
				{data.logs.map((l) => {
					const status = LOG_STATUS[l.status];
					return (
						<li
							className={cn(
								ROW,
								"flex flex-wrap items-start justify-between gap-x-4 gap-y-2"
							)}
							key={l.id}
						>
							<p className="min-w-0 flex-1 basis-64 break-words text-sm">
								{l.message}
							</p>
							<div className="flex items-center gap-3 text-sm">
								{status ? (
									<StatusPill tone={status.tone}>{status.label}</StatusPill>
								) : null}
								<StaffTime date={l.createdAt} />
							</div>
						</li>
					);
				})}
			</ul>
		</ListPanel>
	);
}

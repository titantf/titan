"use client";

import type { AdminUserDetail, ServerLogStatus } from "@hype/contracts/admin";
import { ledgerSentence } from "@hype/contracts/ledger";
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
import { CopyButton } from "@/components/core/copy-button";
import { CurrencyAmount } from "@/components/core/currency-amount";
import { playerBansHref } from "@/lib/ban-board";
import { formatNumber } from "@/lib/format";

import { banState } from "./ban-state";
import { isAllServers, scopeText } from "./server-scope";
import { useServerChoices } from "./use-server-choices";

type Detail = AdminUserDetail;

const CURRENCY_LABEL = {
	credits: "Credits",
	gems: "Gems",
	luckycoins: "Lucky coins",
	tickets: "Reward tickets",
} as const;

const isCurrency = (value: string): value is keyof typeof CURRENCY_LABEL =>
	Object.hasOwn(CURRENCY_LABEL, value);

export const currencyLabel = (currency: string): string =>
	isCurrency(currency) ? CURRENCY_LABEL[currency] : currency;

/** An amount with its icon; an unknown currency keeps its name. */
export function BalanceAmount({
	amount,
	currency,
	sign = "",
}: {
	amount: number;
	currency: string;
	sign?: "" | "+" | "-";
}) {
	return isCurrency(currency) ? (
		<CurrencyAmount amount={amount} currency={currency} sign={sign} />
	) : (
		<>
			{sign}
			{formatNumber(amount)} {currency}
		</>
	);
}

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

/** A panel's button to the page with all of it, already on this player. */
const seeAll = (href: string, label: string) => (
	<Button
		nativeButton={false}
		render={<Link href={href as Route} />}
		size="sm"
		variant="outline"
	>
		{label}
	</Button>
);

export function LedgerPanel({
	data,
	fullLedger,
}: {
	data: Detail;
	/** The whole ledger, or one currency, for staff who may open it. */
	fullLedger?: (currency?: string) => string;
}) {
	return (
		<ListPanel
			actions={fullLedger ? seeAll(fullLedger(), "Full ledger") : null}
			empty={data.ledger.length === 0 ? "No balance changes yet." : null}
			hint="The last 25 balance changes"
			title="Ledger"
		>
			<Table aria-label="Ledger">
				<TableHeader>
					<TableRow>
						<TableHead className="hidden pl-4 sm:table-cell md:pl-5">
							When
						</TableHead>
						<TableHead className="pl-4 sm:pl-2">Reason</TableHead>
						<TableHead className="pr-4 text-right sm:pr-2">Change</TableHead>
						<TableHead className="hidden pr-4 text-right sm:table-cell md:pr-5">
							Balance after
						</TableHead>
					</TableRow>
				</TableHeader>
				<TableBody>
					{data.ledger.map((e) => (
						<TableRow key={e.id}>
							<TableCell className="hidden pl-4 sm:table-cell md:pl-5">
								<StaffTime date={e.createdAt} />
							</TableCell>
							<TableCell className="max-w-72 whitespace-normal pl-4 sm:pl-2">
								{fullLedger ? (
									<Link
										className="block break-words hover:underline"
										href={fullLedger(e.currency) as Route}
										title={e.reason}
									>
										{ledgerSentence(e.reason, e.delta)}
									</Link>
								) : (
									<span className="block break-words" title={e.reason}>
										{ledgerSentence(e.reason, e.delta)}
									</span>
								)}
								{e.meta?.note ? (
									<span className="block break-words text-muted-foreground text-xs">
										{e.meta.note}
									</span>
								) : null}
								<span className="block text-muted-foreground text-xs sm:hidden">
									<StaffTime date={e.createdAt} />
								</span>
							</TableCell>
							<TableCell
								className={cn(
									"pr-4 text-right font-medium tabular-nums sm:pr-2",
									e.delta < 0 ? "text-destructive" : "text-success"
								)}
							>
								<BalanceAmount
									amount={Math.abs(e.delta)}
									currency={e.currency}
									sign={e.delta > 0 ? "+" : "-"}
								/>
							</TableCell>
							<TableCell className="hidden pr-4 text-right tabular-nums sm:table-cell md:pr-5">
								<BalanceAmount amount={e.balanceAfter} currency={e.currency} />
							</TableCell>
						</TableRow>
					))}
				</TableBody>
			</Table>
		</ListPanel>
	);
}

const ROWS = "space-y-1.5 px-2 pb-2 md:px-3 md:pb-3";
const ROW = "rounded-lg bg-tint p-3";

export function BanHistoryPanel({ data }: { data: Detail }) {
	const bans = data.bans ?? [];
	const { steamId } = data.user;
	// Names for scoped rows; no request when every ban covers all servers.
	const choices = useServerChoices(bans.some((b) => !isAllServers(b.servers)));
	return (
		<ListPanel
			actions={
				steamId && bans.length > 0
					? seeAll(playerBansHref(steamId), "On the Ban Board")
					: null
			}
			empty={bans.length === 0 ? "No bans on record." : null}
			hint="Website and in-game bans, newest first"
			title="Ban history"
		>
			<ul className={ROWS}>
				{bans.map((b) => {
					const state = banState(b);
					const banId = String(b.legacyId ?? b.id);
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
								<div className="flex flex-wrap items-center gap-x-1 text-muted-foreground text-xs tabular-nums">
									<span className="break-all">Ban ID {banId}</span>
									<CopyButton
										label="Copy ban ID"
										size="icon-xs"
										value={banId}
									/>
									<span>{scopeText(b.servers, choices.data)}</span>
								</div>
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
	accepted: { label: "Follow up accepted", tone: "good" },
	not_accepted: { label: "Not accepted", tone: "bad" },
	optional: { label: "Follow up optional", tone: "neutral" },
	rejected: { label: "Rejected", tone: "bad" },
	required: { label: "Follow up required", tone: "wait" },
	submitted: { label: "Follow up sent", tone: "accent" },
};

/** What this player did as staff. Left out for players who never acted as staff. */
export function StaffActivityPanel({
	data,
	fullLog,
}: {
	data: Detail;
	/** The audit log on this staff member, for staff who may open it. */
	fullLog?: string;
}) {
	if (data.logs.length === 0) {
		return null;
	}
	return (
		<ListPanel
			actions={fullLog ? seeAll(fullLog, "Full log") : null}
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

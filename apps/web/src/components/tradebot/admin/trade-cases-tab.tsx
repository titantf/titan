"use client";

import { Badge } from "@hype/ui/components/badge";
import { Skeleton } from "@hype/ui/components/skeleton";
import { TableRow } from "@hype/ui/components/table";
import { useQuery } from "@tanstack/react-query";

import { OnePlayerFilter } from "@/components/admin/kit/one-player-filter";
import { staffPlayerHref } from "@/components/admin/kit/person";
import { StackCell } from "@/components/admin/kit/stack-table";
import {
	IN_PLACE,
	useUrlFilters,
} from "@/components/admin/kit/use-url-filters";
import { FilterChip } from "@/components/site/filter-chip";
import { QueryError } from "@/components/site/query-state";
import { RelativeTime } from "@/components/site/relative-time";
import { PlayerLink } from "@/components/social/profile-hover";
import { api } from "@/lib/api-client";
import { ADMIN_KEY_PAYMENTS_KEY } from "@/lib/live/query-keys";
import { livePoll } from "@/lib/query-policy";

import { ProductAmount } from "../panel/product-amount";
import { type AdminColumn, AdminTable } from "./admin-table";
import { SettleDebt } from "./settle-debt";

// Trade cases (#1253): every bot trade that is not simply done. Held (trade
// hold or escrow), pending (waits for the player's offer or for Steam),
// reversed (Steam took a paid trade back: what was taken, what is owed) and
// failed (closed without a payment, with the Steam reason the player saw).

const VIEWS = [
	{ hint: "Trade hold or Steam escrow", label: "Held", value: "held" },
	{
		hint: "Waiting for the offer or Steam",
		label: "Pending",
		value: "pending",
	},
	{
		hint: "Paid, then reversed on Steam",
		label: "Reversed",
		value: "reversed",
	},
	{ hint: "Closed without a payment", label: "Failed", value: "failed" },
] as const;
type View = (typeof VIEWS)[number]["value"];

/** Same shape as the server's GET /api/tradebot/admin/trades rows. */
interface TradeCase {
	at: string | null;
	code: string | null;
	hold: {
		checkedAt: string | null;
		days: number;
		endsAt: string | null;
		status: "clear" | "held" | "unknown";
	} | null;
	id: string;
	message: string;
	orderId: string | null;
	owed: number;
	payout: number;
	product: string;
	reason: string | null;
	revoked: number;
	status: string;
	steamId: string;
	tradeOfferId: string | null;
	userId: string;
}

const COLUMNS: AdminColumn[] = [
	{ label: "When" },
	{ label: "Steam ID" },
	{ label: "Code" },
	{ label: "Status" },
	{ label: "Trade hold" },
	{ label: "Reason" },
	{ label: "Taken back", numeric: true },
	{ label: "Owed", numeric: true },
	{ label: "Trade offer" },
];

/** The most cases the server sends for one view (listTradeCases). */
const MOST = 200;

// Module constant: useUrlFilters wants a stable object.
const VIEW_DEFAULTS = { user: "", view: "held" };

const isView = (value: string): value is View =>
	VIEWS.some((v) => v.value === value);

function HoldCell({ hold }: { hold: TradeCase["hold"] }) {
	if (!hold) {
		return <span className="text-muted-foreground">Not checked</span>;
	}
	if (hold.status === "held") {
		return (
			<Badge variant="destructive">
				{hold.days} {hold.days === 1 ? "day" : "days"}
			</Badge>
		);
	}
	return (
		<span className="text-muted-foreground">
			{hold.status === "clear" ? "None" : "Unknown"}
		</span>
	);
}

function CaseRow({ row }: { row: TradeCase }) {
	// What is taken back is money: credits (in cents) or gems, never Titan+.
	const currency = row.product === "credits" ? "credits" : "gems";
	return (
		<TableRow>
			<StackCell className="whitespace-nowrap" label="When">
				{row.at ? <RelativeTime date={row.at} /> : "—"}
			</StackCell>
			<StackCell className="font-mono text-xs" lead>
				<PlayerLink
					className="hover:underline"
					href={staffPlayerHref(row.userId)}
					steamId={row.steamId}
				>
					{row.steamId}
				</PlayerLink>
			</StackCell>
			<StackCell className="font-mono text-xs" label="Code">
				{row.code ?? "—"}
			</StackCell>
			<StackCell label="Status">
				<Badge variant="secondary">{row.status}</Badge>
			</StackCell>
			<StackCell label="Trade hold">
				<HoldCell hold={row.hold} />
			</StackCell>
			<StackCell className="max-w-80" label="Reason">
				<div className="font-mono text-xs">{row.reason ?? "—"}</div>
				{row.message ? (
					<div className="text-muted-foreground text-xs">{row.message}</div>
				) : null}
			</StackCell>
			<StackCell className="text-right tabular-nums" label="Taken back">
				{row.revoked ? (
					<ProductAmount months={0} payout={row.revoked} product={currency} />
				) : (
					"—"
				)}
			</StackCell>
			<StackCell className="text-right tabular-nums" label="Owed">
				{row.owed ? (
					<>
						<span className="font-medium text-destructive">
							<ProductAmount months={0} payout={row.owed} product={currency} />
						</span>
						<SettleDebt currency={currency} userId={row.userId} />
					</>
				) : (
					"—"
				)}
			</StackCell>
			<StackCell className="font-mono text-xs" label="Trade offer">
				{row.tradeOfferId ? (
					<a
						className="underline-offset-4 hover:underline"
						href={`https://steamcommunity.com/tradeoffer/${row.tradeOfferId}/`}
						rel="noreferrer"
						target="_blank"
					>
						{row.tradeOfferId}
					</a>
				) : (
					"—"
				)}
			</StackCell>
		</TableRow>
	);
}

/** Held, pending, reversed and failed bot trades, one view at a time. */
export function TradeCasesTab() {
	const [filters, set] = useUrlFilters(VIEW_DEFAULTS, IN_PLACE);
	const view: View = isView(filters.view) ? filters.view : "held";
	const { user } = filters;
	const cases = useQuery({
		queryFn: () =>
			api.get<{ cases: TradeCase[]; view: View }>(
				"/api/tradebot/admin/trades",
				{ user: user || undefined, view }
			),
		queryKey: [...ADMIN_KEY_PAYMENTS_KEY, "trades", view, user],
		refetchInterval: livePoll(30_000),
	});
	const hint = VIEWS.find((v) => v.value === view)?.hint ?? "";

	return (
		<div className="space-y-3">
			{user ? (
				<OnePlayerFilter id={user} onClear={() => set({ user: "" })} />
			) : null}
			<div className="flex flex-wrap items-center gap-2">
				{VIEWS.map((v) => (
					<FilterChip
						key={v.value}
						onClick={() => set({ view: v.value })}
						pressed={v.value === view}
					>
						{v.label}
					</FilterChip>
				))}
				<span className="text-muted-foreground text-sm">{hint}</span>
			</div>
			{cases.isPending ? <Skeleton className="h-64 w-full" /> : null}
			{cases.isError && !cases.data ? (
				<QueryError error={cases.error} onRetry={() => cases.refetch()} />
			) : null}
			{cases.data ? (
				<AdminTable
					columns={COLUMNS}
					empty="No trades in this view."
					rows={cases.data.cases.map((row) => (
						<CaseRow key={row.id} row={row} />
					))}
				/>
			) : null}
			{(cases.data?.cases.length ?? 0) >= MOST ? (
				<p className="text-muted-foreground text-sm">
					Only the newest {MOST} are shown.
					{user
						? ""
						: " For older ones, open Problem trades on a player's staff page."}
				</p>
			) : null}
		</div>
	);
}

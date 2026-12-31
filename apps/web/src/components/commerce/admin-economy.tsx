"use client";

// /admin/commerce/economy: the whole economy for staff. What every player
// holds (from the last read of every balance plus each change since), what
// came in and went out over a range, by country, and the biggest holders.
// Filters (currency, range, country) live in the address bar.
import {
	ECONOMY_RANGE_LABELS,
	ECONOMY_RANGES,
	type EconomyOverview,
	type EconomyRange,
} from "@hype/contracts/economy";
import type { LedgerCurrency } from "@hype/contracts/ledger";
import { Button } from "@hype/ui/components/button";
import {
	keepPreviousData,
	useMutation,
	useQuery,
	useQueryClient,
} from "@tanstack/react-query";
import { RefreshCwIcon, WalletIcon, XIcon } from "lucide-react";

import { FilterBar, FilterChips } from "@/components/admin/kit/controls";
import { StaffTime } from "@/components/admin/kit/staff-time";
import { Panel, PanelTitle, StatTile } from "@/components/admin/kit/surface";
import { useUrlFilters } from "@/components/admin/kit/use-url-filters";
import { CurrencyAmount } from "@/components/core/currency-amount";
import { QueryView } from "@/components/site/query-state";
import { api } from "@/lib/api-client";
import { formatNumberFull } from "@/lib/format";
import { toast } from "@/lib/toast";

import {
	CountriesPanel,
	FlowsPanel,
	TopHoldersPanel,
} from "./admin-economy-panels";
import { economyLedgerApi } from "./economy-paths";
import { LedgerChartPanel } from "./exchange/ledger-chart";
import {
	CURRENCY_LABELS,
	isLedgerCurrency,
	LEDGER_CURRENCIES,
} from "./exchange/ledger-format";
import { toastError } from "./use-api-error";

const KEY = ["admin", "economy"] as const;

const FILTERS = { country: "", currency: "credits", range: "7d" };

const CURRENCY_OPTIONS = LEDGER_CURRENCIES.map((value) => ({
	label: CURRENCY_LABELS[value],
	value,
}));

const RANGE_OPTIONS = ECONOMY_RANGES.map((value) => ({
	label: ECONOMY_RANGE_LABELS[value],
	value,
}));

const isRange = (value: string): value is EconomyRange =>
	(ECONOMY_RANGES as readonly string[]).includes(value);

/** Start of the day the range starts on, for the per-day chart. */
const chartFrom = (from: string | null) =>
	from ? `${from.slice(0, 10)}T00:00:00.000Z` : undefined;

const SAMPLE: EconomyOverview = {
	countries: Array.from({ length: 6 }, (_, i) => ({
		country: `Country ${i}`,
		in: 100,
		net: 0,
		out: 100,
		players: 100,
		total: 1000,
	})),
	country: null,
	currency: "credits",
	flows: {
		entries: 10,
		groups: [{ group: "shop", in: 10, net: 0, out: 10 }],
		in: 10,
		net: 0,
		out: 10,
		players: 1,
		reasons: [],
	},
	from: null,
	holdings: LEDGER_CURRENCIES.map((currency) => ({
		currency,
		holders: 100,
		total: 1000,
	})),
	players: 1000,
	range: "7d",
	snapshotAt: new Date(0).toISOString(),
	top: [],
};

interface SnapshotDone {
	countries: number;
	snapshotAt: string;
	tookMs: number;
}

export function EconomyDashboard() {
	const queryClient = useQueryClient();
	const [filters, setFilters] = useUrlFilters(FILTERS);
	const currency: LedgerCurrency = isLedgerCurrency(filters.currency)
		? filters.currency
		: "credits";
	const range: EconomyRange = isRange(filters.range) ? filters.range : "7d";
	const country = filters.country || null;
	const { data, error, isPending, refetch } = useQuery({
		placeholderData: keepPreviousData,
		queryFn: () =>
			api.get<EconomyOverview>("/api/admin/economy", {
				country: country ?? undefined,
				currency,
				range,
			}),
		queryKey: [...KEY, currency, range, country],
	});
	const refresh = useMutation({
		mutationFn: () => api.post<SnapshotDone>("/api/admin/economy/snapshot"),
		onError: (e) => toastError(e, "The balances were not read. Try again."),
		onSuccess: (done) => {
			toast.success(
				`Read every balance in ${(done.tookMs / 1000).toFixed(1)} s.`
			);
			return queryClient.invalidateQueries({ queryKey: KEY });
		},
	});
	const place = country ?? "Whole world";
	return (
		<div className="space-y-5">
			<FilterBar>
				<FilterChips
					label="Currency"
					onChange={(value) => setFilters({ currency: value })}
					options={CURRENCY_OPTIONS}
					value={currency}
				/>
				<FilterChips
					label="Time range"
					onChange={(value) => setFilters({ range: value })}
					options={RANGE_OPTIONS}
					value={range}
				/>
				{country ? (
					<Button
						onClick={() => setFilters({ country: "" })}
						size="sm"
						variant="secondary"
					>
						{country}
						<XIcon aria-hidden />
						<span className="sr-only">Show the whole world</span>
					</Button>
				) : null}
			</FilterBar>
			<QueryView
				data={data}
				error={error}
				errorTitle="The economy did not load"
				label="Loading the economy"
				loading={isPending}
				onRetry={() => refetch()}
				sample={SAMPLE}
			>
				{(overview) => (
					<div className="space-y-5">
						<Panel className="space-y-4">
							<PanelTitle
								actions={
									<Button
										busy={refresh.isPending}
										onClick={() => refresh.mutate()}
										size="sm"
										variant="outline"
									>
										<RefreshCwIcon
											aria-hidden
											className={refresh.isPending ? "animate-spin" : undefined}
										/>
										Read balances now
									</Button>
								}
								hint={
									<>
										{formatNumberFull(overview.players)} players. Balances read{" "}
										<StaffTime
											date={overview.snapshotAt}
											line
											relative={false}
										/>
										, plus every change since.
									</>
								}
								icon={WalletIcon}
								title={`Held now: ${place}`}
							/>
							<div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
								{overview.holdings.map((h) => (
									<button
										aria-pressed={h.currency === currency}
										className="rounded-xl text-left outline-none ring-brand focus-visible:ring-2 aria-pressed:ring-2"
										key={h.currency}
										onClick={() => setFilters({ currency: h.currency })}
										type="button"
									>
										<StatTile
											className="h-full bg-tint"
											hint={`${formatNumberFull(h.holders)} ${h.holders === 1 ? "player holds" : "players hold"} some`}
											label={CURRENCY_LABELS[h.currency]}
											value={
												<CurrencyAmount
													amount={h.total}
													className="text-xl xl:text-3xl"
													currency={h.currency}
												/>
											}
										/>
									</button>
								))}
							</div>
						</Panel>
						<LedgerChartPanel
							currency={currency}
							from={chartFrom(overview.from)}
							path={`${economyLedgerApi(country)}/chart`}
						/>
						<div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
							<FlowsPanel overview={overview} />
							<TopHoldersPanel
								currency={currency}
								place={place}
								top={overview.top}
							/>
						</div>
						<CountriesPanel
							countries={overview.countries}
							currency={currency}
							onPick={(value) =>
								setFilters({ country: value === country ? "" : value })
							}
							selected={country}
						/>
					</div>
				)}
			</QueryView>
		</div>
	);
}

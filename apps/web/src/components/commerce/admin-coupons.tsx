"use client";

import type { CouponKind, CouponSort } from "@hype/contracts/exchange-hub";
import type { PageResult } from "@hype/contracts/pagination";
import { Badge } from "@hype/ui/components/badge";
import { Button } from "@hype/ui/components/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import { ListReset } from "@hype/ui/components/list-reset";
import { OptionSelect } from "@hype/ui/components/option-select";
import {
	TableBody,
	TableHead,
	TableHeader,
	TableRow,
} from "@hype/ui/components/table";
import { useListMemory } from "@hype/ui/hooks/use-list-memory";
import { defineList, oneOf } from "@hype/ui/lib/list-memory";
import {
	keepPreviousData,
	useInfiniteQuery,
	useMutation,
	useQueryClient,
} from "@tanstack/react-query";
import { useState } from "react";
import { useSearchText } from "@/components/admin/content/use-search-text";
import { SearchField, SortSelect } from "@/components/admin/kit/controls";
import { StackCell, StackTable } from "@/components/admin/kit/stack-table";
import {
	IN_PLACE,
	useUrlFilters,
} from "@/components/admin/kit/use-url-filters";
import { CopyButton } from "@/components/core/copy-button";
import { CurrencyText } from "@/components/core/currency-amount";
import { ReasonDialog } from "@/components/core/reason-dialog";
import {
	InfiniteEnd,
	nextPageParam,
	uniqueItems,
} from "@/components/site/infinite-list";
import { QueryView } from "@/components/site/query-state";
import { api } from "@/lib/api-client";
import { changeLists } from "@/lib/instant-save";
import { toast } from "@/lib/toast";
import { formatViewerDateTime } from "@/lib/utc";

import { CouponEditDialog } from "./admin-coupon-edit";
import type { AdminCoupon, CouponState } from "./exchange/types";
import { toastError } from "./use-api-error";

export const COUPONS_KEY = ["commerce", "admin", "coupons"] as const;
const KEY = COUPONS_KEY;
const PAGE_SIZE = 25;

const STATE_LABEL: Record<CouponState, string> = {
	active: "Active",
	disabled: "Disabled",
	expired: "Expired",
	used_up: "Used up",
};
const STATE_VARIANT: Record<
	CouponState,
	"default" | "secondary" | "outline" | "destructive"
> = {
	active: "default",
	disabled: "destructive",
	expired: "outline",
	used_up: "secondary",
};
const STATES = Object.keys(STATE_LABEL) as CouponState[];

const KIND_OPTIONS: { label: string; value: CouponKind | "" }[] = [
	{ label: "Promo and gift cards", value: "" },
	{ label: "Promo codes", value: "promo" },
	{ label: "Gift cards", value: "giftcard" },
];

const SORT_OPTIONS: { label: string; value: CouponSort }[] = [
	{ label: "Newest first", value: "newest" },
	{ label: "Oldest first", value: "oldest" },
	{ label: "Code A to Z", value: "code" },
];

/** The search is in the address: a reload and a shared link keep it. */
const SEARCH_DEFAULTS = { "code-q": "" };

/** What the list keeps for the next visit (#1623). */
const COUPON_LIST = defineList<{
	kind: CouponKind | "";
	sort: CouponSort;
	state: CouponState | "";
}>("admin-coupons", {
	kind: oneOf(
		KIND_OPTIONS.map(({ value }) => value),
		""
	),
	sort: oneOf(
		SORT_OPTIONS.map(({ value }) => value),
		"newest"
	),
	state: oneOf(["", ...STATES], ""),
});

/** Layout only, never shown: a usual first page of codes. */
const SAMPLE_PAGE: PageResult<AdminCoupon> = {
	items: Array.from({ length: 8 }, (_, n) => ({
		awayDays: 0,
		code: "SPRING2026",
		comments: n % 2 === 0 ? "Spring sale" : "",
		createdAt: "2026-01-01T00:00:00.000Z",
		disabledAt: null,
		expiresAt: "2026-01-01T00:00:00.000Z",
		id: `sample-${n}`,
		kind: "promo",
		reward: "$5.00 credits",
		state: "active",
		uses: 100,
		usesRemaining: 42,
		validSeconds: 0,
	})),
	limit: PAGE_SIZE,
	page: 1,
	pages: 1,
	total: 8,
};

function kindLabel(c: AdminCoupon): string {
	if (c.awayDays > 0) {
		return `Comeback, away ${c.awayDays} days`;
	}
	return c.kind === "giftcard" ? "Gift card" : "Promo";
}

function usesLabel(c: AdminCoupon): string {
	return c.uses === 0 ? "Unlimited" : `${c.usesRemaining} of ${c.uses}`;
}

/** Disable or enable a code, with the reason that goes to the staff log. */
function ToggleButton({ coupon }: { coupon: AdminCoupon }) {
	const queryClient = useQueryClient();
	const off = coupon.disabledAt !== null;
	const toggle = useMutation({
		mutationFn: (reason: string) =>
			api.put<{ coupon: AdminCoupon }>(
				`/api/commerce/admin/coupons/${coupon.id}/disabled`,
				{ disabled: !off, reason }
			),
		onError: (e) => toastError(e),
		onSuccess: ({ coupon: saved }) => {
			toast.success(
				off
					? `${coupon.code} can be redeemed again`
					: `${coupon.code} is switched off`
			);
			// The row shows the answer, so the window need not wait for the list.
			changeLists<AdminCoupon>(
				queryClient,
				KEY,
				({ id }) => id === saved.id,
				() => saved
			);
			queryClient.invalidateQueries({ queryKey: KEY });
		},
	});
	return (
		<ReasonDialog
			confirmLabel={off ? "Enable code" : "Disable code"}
			description={
				off
					? `Players can redeem ${coupon.code} again, within its uses and expiry.`
					: `Nobody can redeem ${coupon.code} until it is enabled again. What players already received from it stays with them.`
			}
			destructive={!off}
			onConfirm={(reason) => toggle.mutateAsync(reason)}
			title={off ? `Enable ${coupon.code}?` : `Disable ${coupon.code}?`}
			trigger={<Button busy={toggle.isPending} size="sm" variant="outline" />}
		>
			{off ? "Enable" : "Disable"}
		</ReasonDialog>
	);
}

/**
 * Promo and gift card codes for staff: search, state, copy, switch off and on
 * (admin) and edit uses left and expiry (root). Creating a code is the
 * Add promo code card above (root).
 */
export function AdminCoupons({ isRoot }: { isRoot: boolean }) {
	const [{ "code-q": q }, setAddress] = useUrlFilters(
		SEARCH_DEFAULTS,
		IN_PLACE
	);
	const [search, setSearch] = useSearchText(q, (next) =>
		setAddress({ "code-q": next })
	);
	const { changed, pending, reset, set, values } = useListMemory(COUPON_LIST);
	const { kind, sort, state } = values;
	const [editing, setEditing] = useState<AdminCoupon | null>(null);

	const coupons = useInfiniteQuery({
		getNextPageParam: (last: PageResult<AdminCoupon>) => nextPageParam(last),
		initialPageParam: 1,
		placeholderData: keepPreviousData,
		queryFn: ({ pageParam }) =>
			api.get<PageResult<AdminCoupon>>("/api/commerce/admin/coupons", {
				limit: PAGE_SIZE,
				page: pageParam,
				kind: kind || undefined,
				q: q || undefined,
				sort,
				state: state || undefined,
			}),
		queryKey: [...KEY, q, state, kind, sort],
	});
	const first = coupons.data?.pages[0];
	// Every page loaded so far, as one.
	const data = first && {
		...first,
		items: uniqueItems(coupons.data?.pages, (c) => c.id),
	};

	return (
		<Card size="sm" {...pending}>
			<CardHeader>
				<CardTitle>Codes</CardTitle>
				<CardDescription>
					Promo codes and purchased gift cards. Disabling needs admin and a
					reason; changing uses left or expiry needs root. Both are logged.
				</CardDescription>
			</CardHeader>
			<CardContent className="space-y-3">
				<div className="flex flex-wrap items-center gap-2">
					<SearchField
						label="Search codes"
						onChange={setSearch}
						placeholder="Search by the start of a code"
						value={search}
					/>
					<div className="w-40">
						<OptionSelect
							aria-label="State"
							onValueChange={(next) => set({ state: next as CouponState | "" })}
							options={[
								{ label: "Any state", value: "" },
								...STATES.map((s) => ({ label: STATE_LABEL[s], value: s })),
							]}
							value={state}
						/>
					</div>
					<div className="w-48">
						<OptionSelect
							aria-label="Kind"
							onValueChange={(next) => set({ kind: next as CouponKind | "" })}
							options={KIND_OPTIONS}
							value={kind}
						/>
					</div>
					<SortSelect
						onChange={(next) => set({ sort: next })}
						options={SORT_OPTIONS}
						value={sort}
					/>
					<ListReset changed={changed} onReset={reset} />
				</div>
				<QueryView
					data={data}
					empty={
						<p className="text-muted-foreground text-sm">
							{q || state || kind
								? "No code matches. Clear the search or pick another filter."
								: "No codes yet. Root can add one with the form above."}
						</p>
					}
					error={coupons.error}
					errorTitle="Couldn't load codes"
					isEmpty={(shown) => shown.items.length === 0}
					label="Loading codes"
					loading={coupons.isPending}
					onRetry={() => coupons.refetch()}
					sample={SAMPLE_PAGE}
				>
					{(shown) => (
						<>
							<StackTable aria-label="Codes" stack="5xl">
								<TableHeader>
									<TableRow>
										<TableHead>Code</TableHead>
										<TableHead>State</TableHead>
										<TableHead>Reward</TableHead>
										<TableHead>Uses left</TableHead>
										<TableHead>Expires</TableHead>
										<TableHead className="text-right">Actions</TableHead>
									</TableRow>
								</TableHeader>
								<TableBody>
									{shown.items.map((c) => (
										<TableRow key={c.id}>
											<StackCell lead>
												<div className="flex items-center gap-1">
													<span className="font-medium tracking-wide">
														{c.code}
													</span>
													<CopyButton
														label={`Copy code ${c.code}`}
														size="icon-xs"
														value={c.code}
													/>
												</div>
												<span className="block text-muted-foreground text-xs">
													{kindLabel(c)}
													{c.comments ? `. ${c.comments}` : ""}
												</span>
											</StackCell>
											<StackCell label="State">
												<Badge variant={STATE_VARIANT[c.state]}>
													{STATE_LABEL[c.state]}
												</Badge>
											</StackCell>
											<StackCell label="Reward">
												<CurrencyText>{c.reward}</CurrencyText>
											</StackCell>
											<StackCell className="tabular-nums" label="Uses left">
												{usesLabel(c)}
											</StackCell>
											<StackCell label="Expires">
												{c.expiresAt
													? formatViewerDateTime(c.expiresAt)
													: "Never"}
											</StackCell>
											<StackCell>
												<div className="flex justify-end gap-1.5">
													<ToggleButton coupon={c} />
													{isRoot ? (
														<Button
															onClick={() => setEditing(c)}
															size="sm"
															variant="outline"
														>
															Edit
														</Button>
													) : null}
												</div>
											</StackCell>
										</TableRow>
									))}
								</TableBody>
							</StackTable>
							{shown.pages > 1 ? (
								<InfiniteEnd
									count={shown.items.length}
									noun="codes"
									query={coupons}
									skeletonClassName="h-12 rounded-lg"
								/>
							) : null}
						</>
					)}
				</QueryView>
			</CardContent>
			<CouponEditDialog coupon={editing} onClose={() => setEditing(null)} />
		</Card>
	);
}

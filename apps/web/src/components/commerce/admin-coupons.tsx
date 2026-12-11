"use client";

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
import { Input } from "@hype/ui/components/input";
import { NativeSelect } from "@hype/ui/components/native-select";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@hype/ui/components/table";
import {
	keepPreviousData,
	useMutation,
	useQuery,
	useQueryClient,
} from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { CopyButton } from "@/components/core/copy-button";
import { ReasonDialog } from "@/components/core/reason-dialog";
import { QueryView } from "@/components/site/query-state";
import { api } from "@/lib/api-client";
import { formatDateTime } from "@/lib/format";
import { toast } from "@/lib/toast";

import { CouponEditDialog } from "./admin-coupon-edit";
import type { AdminCoupon, CouponState } from "./exchange/types";
import { toastError } from "./use-api-error";

const KEY = ["commerce", "admin", "coupons"] as const;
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

/** Layout only, never shown: a usual first page of codes. */
const SAMPLE_PAGE: PageResult<AdminCoupon> = {
	items: Array.from({ length: 8 }, (_, n) => ({
		code: "SPRING2026",
		comments: n % 2 === 0 ? "Spring sale" : "",
		createdAt: "2026-01-01T00:00:00.000Z",
		disabledAt: null,
		expiresAt: "2026-01-01T00:00:00.000Z",
		id: `sample-${n}`,
		kind: "promo",
		reward: "500 credits",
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

function usesLabel(c: AdminCoupon): string {
	return c.uses === 0 ? "Unlimited" : `${c.usesRemaining} of ${c.uses}`;
}

/** Disable or enable a code, with the reason that goes to the staff log. */
function ToggleButton({ coupon }: { coupon: AdminCoupon }) {
	const queryClient = useQueryClient();
	const off = coupon.disabledAt !== null;
	const toggle = useMutation({
		mutationFn: (reason: string) =>
			api.put(`/api/commerce/admin/coupons/${coupon.id}/disabled`, {
				disabled: !off,
				reason,
			}),
		onError: (e) => toastError(e),
		onSuccess: async () => {
			toast.success(
				off
					? `${coupon.code} can be redeemed again`
					: `${coupon.code} is switched off`
			);
			await queryClient.invalidateQueries({ queryKey: KEY });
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
			onConfirm={(reason) => toggle.mutate(reason)}
			title={off ? `Enable ${coupon.code}?` : `Disable ${coupon.code}?`}
			trigger={
				<Button disabled={toggle.isPending} size="sm" variant="outline" />
			}
		>
			{off ? "Enable" : "Disable"}
		</ReasonDialog>
	);
}

/**
 * Promo and gift card codes for staff: search, state, copy, switch off and on
 * (admin) and edit uses left and expiry (root). Creating a code stays in the
 * form above (root).
 */
export function AdminCoupons({ isRoot }: { isRoot: boolean }) {
	const [search, setSearch] = useState("");
	const [q, setQ] = useState("");
	const [state, setState] = useState<CouponState | "">("");
	const [page, setPage] = useState(1);
	const [editing, setEditing] = useState<AdminCoupon | null>(null);
	useEffect(() => {
		const timer = setTimeout(() => {
			setQ(search.trim());
			setPage(1);
		}, 300);
		return () => clearTimeout(timer);
	}, [search]);

	const coupons = useQuery({
		placeholderData: keepPreviousData,
		queryFn: () =>
			api.get<PageResult<AdminCoupon>>("/api/commerce/admin/coupons", {
				limit: PAGE_SIZE,
				page,
				q: q || undefined,
				state: state || undefined,
			}),
		queryKey: [...KEY, q, state, page],
	});
	const { data } = coupons;

	return (
		<Card size="sm">
			<CardHeader>
				<CardTitle>Codes</CardTitle>
				<CardDescription>
					Promo codes and purchased gift cards. Disabling needs admin and a
					reason; changing uses left or expiry needs root. Both are logged.
				</CardDescription>
			</CardHeader>
			<CardContent className="space-y-3">
				<div className="flex flex-wrap gap-2">
					<Input
						aria-label="Search codes"
						className="min-w-0 flex-1 basis-48"
						onChange={(e) => setSearch(e.target.value)}
						placeholder="Search by the start of a code"
						value={search}
					/>
					<div className="w-40">
						<NativeSelect
							aria-label="State"
							onChange={(e) => {
								setState(e.target.value as CouponState | "");
								setPage(1);
							}}
							value={state}
						>
							<option value="">Any state</option>
							{STATES.map((s) => (
								<option key={s} value={s}>
									{STATE_LABEL[s]}
								</option>
							))}
						</NativeSelect>
					</div>
				</div>
				<QueryView
					data={data}
					empty={
						<p className="text-muted-foreground text-sm">
							{q || state
								? "No code matches. Clear the search or pick another state."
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
							<div className="overflow-x-auto">
								<Table>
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
												<TableCell>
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
														{c.kind === "giftcard" ? "Gift card" : "Promo"}
														{c.comments ? `. ${c.comments}` : ""}
													</span>
												</TableCell>
												<TableCell>
													<Badge variant={STATE_VARIANT[c.state]}>
														{STATE_LABEL[c.state]}
													</Badge>
												</TableCell>
												<TableCell>{c.reward}</TableCell>
												<TableCell className="tabular-nums">
													{usesLabel(c)}
												</TableCell>
												<TableCell>
													{c.expiresAt ? formatDateTime(c.expiresAt) : "Never"}
												</TableCell>
												<TableCell>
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
												</TableCell>
											</TableRow>
										))}
									</TableBody>
								</Table>
							</div>
							{shown.pages > 1 ? (
								<div className="flex items-center justify-center gap-2">
									<Button
										disabled={page <= 1}
										onClick={() => setPage((p) => p - 1)}
										size="sm"
										variant="outline"
									>
										Previous
									</Button>
									<span className="text-muted-foreground text-xs tabular-nums">
										Page {shown.page} of {shown.pages}
									</span>
									<Button
										disabled={page >= shown.pages}
										onClick={() => setPage((p) => p + 1)}
										size="sm"
										variant="outline"
									>
										Next
									</Button>
								</div>
							) : null}
						</>
					)}
				</QueryView>
			</CardContent>
			<CouponEditDialog coupon={editing} onClose={() => setEditing(null)} />
		</Card>
	);
}

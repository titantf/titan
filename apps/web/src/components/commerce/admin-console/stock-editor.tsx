"use client";

import { Button } from "@hype/ui/components/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import { Input } from "@hype/ui/components/input";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { LabeledField } from "@/components/core/labeled-field";
import { QueryError } from "@/components/site/query-state";
import { ApiError, api } from "@/lib/api-client";
import { toast } from "@/lib/toast";

import { formatUsd } from "../format";
import type { StockInfo } from "../types";
import { toastError } from "../use-api-error";
import {
	type StockDraft,
	type StockPatch,
	stockFields,
	stockPatch,
	typeStock,
} from "./stock-draft";

const STOCK_KEY = ["commerce", "admin", "stock"] as const;
const TYPES = ["key", "refined"] as const;
type StockType = (typeof TYPES)[number];

/** The two inputs of each stock type. */
const INPUTS = [
	{ label: "Price (USD)", name: "price" },
	{ label: "Quantity", name: "qty" },
] as const;

/** TF2 key and refined price and quantity (card purchases and gem withdrawals). */
export function StockEditor() {
	const queryClient = useQueryClient();
	const { data, error, refetch } = useQuery({
		queryFn: () => api.get<StockInfo>("/api/commerce/admin/stock"),
		queryKey: STOCK_KEY,
	});
	const [drafts, setDrafts] = useState<Record<StockType, StockDraft>>({
		key: {},
		refined: {},
	});
	const change = (type: StockType, next: (draft: StockDraft) => StockDraft) =>
		setDrafts((all) => ({ ...all, [type]: next(all[type]) }));
	const save = useMutation({
		mutationFn: ({ patch, type }: { patch: StockPatch; type: StockType }) =>
			api.put<StockInfo>("/api/commerce/admin/stock", { ...patch, type }),
		onError: (e, { type }) => {
			toastError(e);
			if (e instanceof ApiError && e.code === "STOCK_CHANGED") {
				// Show the new number; a typed price stays.
				change(type, ({ price }) => ({ price }));
				queryClient.invalidateQueries({ queryKey: STOCK_KEY });
			}
		},
		onSuccess: (res, { type }) => {
			queryClient.setQueryData(STOCK_KEY, res);
			change(type, () => ({}));
			toast.success("Stock updated");
		},
	});
	const submit = (type: StockType) => {
		if (!data) {
			return;
		}
		const result = stockPatch(drafts[type], data[type]);
		if ("problem" in result) {
			toast.error(result.problem);
		} else {
			save.mutate({ patch: result.patch, type });
		}
	};
	return (
		<Card>
			<CardHeader>
				<CardTitle>Stock</CardTitle>
				<CardDescription>
					TF2 keys / refined available for card purchases and gem withdrawals.
				</CardDescription>
			</CardHeader>
			<CardContent className="grid gap-4 sm:grid-cols-2">
				{error && !data ? (
					<div className="sm:col-span-2">
						<QueryError
							error={error}
							onRetry={() => refetch()}
							title="Couldn't load stock"
						/>
					</div>
				) : null}
				{TYPES.map((type) => (
					<div className="space-y-2 rounded-lg bg-tint p-3" key={type}>
						<p className="font-medium text-sm capitalize">{type}</p>
						{INPUTS.map(({ label, name }) => (
							<LabeledField key={name} label={label}>
								{(id) => (
									<Input
										disabled={!data || save.isPending}
										id={id}
										onChange={(e) => {
											const text = e.target.value;
											if (data) {
												change(type, (draft) =>
													typeStock(draft, name, text, data[type])
												);
											}
										}}
										type="number"
										value={stockFields(drafts[type], data?.[type])[name]}
									/>
								)}
							</LabeledField>
						))}
						<div className="flex items-center justify-between">
							<span className="text-muted-foreground text-xs">
								{data ? formatUsd(data[type].priceCents) : ""}
							</span>
							<Button
								busy={save.isPending}
								disabled={!data}
								onClick={() => submit(type)}
								size="sm"
							>
								Save
							</Button>
						</div>
					</div>
				))}
			</CardContent>
		</Card>
	);
}

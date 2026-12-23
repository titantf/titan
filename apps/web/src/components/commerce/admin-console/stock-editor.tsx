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
import { useEffect, useState } from "react";
import { LabeledField } from "@/components/core/labeled-field";
import { QueryError } from "@/components/site/query-state";
import { api } from "@/lib/api-client";
import { toast } from "@/lib/toast";

import { formatUsd } from "../format";
import type { StockInfo } from "../types";
import { toastError } from "../use-api-error";
import { parseCents, parseWhole } from "./staff-fields";

const STOCK_KEY = ["commerce", "admin", "stock"] as const;
const TYPES = ["key", "refined"] as const;
type StockType = (typeof TYPES)[number];

/** The two inputs of each stock type, as typed. */
const INPUTS = [
	{ label: "Price (USD)", name: "price" },
	{ label: "Quantity", name: "qty" },
] as const;
type StockForm = Record<
	StockType,
	Record<(typeof INPUTS)[number]["name"], string>
>;

/** TF2 key and refined price and quantity (card purchases and gem withdrawals). */
export function StockEditor() {
	const queryClient = useQueryClient();
	const { data, error, refetch } = useQuery({
		queryFn: () => api.get<StockInfo>("/api/commerce/admin/stock"),
		queryKey: STOCK_KEY,
	});
	const [form, setForm] = useState<StockForm>({
		key: { price: "", qty: "" },
		refined: { price: "", qty: "" },
	});
	useEffect(() => {
		if (data) {
			setForm({
				key: {
					price: String(data.key.priceCents / 100),
					qty: String(data.key.quantity),
				},
				refined: {
					price: String(data.refined.priceCents / 100),
					qty: String(data.refined.quantity),
				},
			});
		}
	}, [data]);
	const save = useMutation({
		mutationFn: (type: StockType) => {
			const priceCents = parseCents(form[type].price);
			const quantity = parseWhole(form[type].qty);
			if (priceCents === undefined || quantity === undefined) {
				throw new Error("Enter a valid price and a whole quantity");
			}
			return api.put<StockInfo>("/api/commerce/admin/stock", {
				priceCents,
				quantity,
				type,
			});
		},
		onError: (e) => toastError(e),
		onSuccess: (res) => {
			queryClient.setQueryData(STOCK_KEY, res);
			toast.success("Stock updated");
		},
	});
	return (
		<Card size="sm">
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
										id={id}
										onChange={(e) =>
											setForm((f) => ({
												...f,
												[type]: { ...f[type], [name]: e.target.value },
											}))
										}
										type="number"
										value={form[type][name]}
									/>
								)}
							</LabeledField>
						))}
						<div className="flex items-center justify-between">
							<span className="text-muted-foreground text-xs">
								{data ? formatUsd(data[type].priceCents) : ""}
							</span>
							<Button
								disabled={save.isPending}
								onClick={() => save.mutate(type)}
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

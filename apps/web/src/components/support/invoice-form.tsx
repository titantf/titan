"use client";

import type {
	InvoiceRow,
	InvoiceStatus,
	SponsoredServer,
} from "@hype/contracts/support";
import { Button } from "@hype/ui/components/button";
import {
	Field,
	FieldDescription,
	FieldGroup,
	FieldLabel,
} from "@hype/ui/components/field";
import { Input } from "@hype/ui/components/input";
import { NativeSelect } from "@hype/ui/components/native-select";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/api-client";
import { fromUtcInputValue, toUtcInputValue } from "@/lib/utc";
import { useSubmit } from "./use-submit";

const STATUSES: InvoiceStatus[] = [
	"pending_payment",
	"paid",
	"pending_setup",
	"expired",
	"cancelled",
];
const GATEWAYS = ["-", "Steam", "Paypal"] as const;

/** Issue (_new_invoice.php) or edit (_edit_invoice.php) a sponsored-server invoice. */
export function InvoiceForm({
	orders,
	invoice,
}: {
	orders?: SponsoredServer[];
	invoice?: InvoiceRow;
}) {
	const router = useRouter();
	const [v, setV] = useState({
		description: invoice?.description ?? "",
		itemId: invoice?.itemId ?? "startup_monthly",
		orderNumber: String(orders?.[0]?.number ?? ""),
		paidAt: toUtcInputValue(invoice?.paidAt ?? null),
		price: invoice ? (invoice.priceCents / 100).toFixed(2) : "6.99",
		status: invoice?.status ?? ("pending_payment" as InvoiceStatus),
		txAmount: invoice?.txAmount ?? "",
		txGateway: invoice?.txGateway ?? "-",
		txId: invoice?.txId ?? "",
	});
	const set = (k: keyof typeof v) => (value: string) =>
		setV((s) => ({ ...s, [k]: value }));
	const body = () => ({
		description: v.description,
		itemId: v.itemId,
		paidAt: v.paidAt ? fromUtcInputValue(v.paidAt) : null,
		price: Number(v.price),
		status: v.status,
		txAmount: v.txAmount,
		txGateway: v.txGateway,
		txId: v.txId,
	});
	const save = useSubmit(
		() =>
			invoice
				? api.patch<{ number: number }>(
						`/api/support/admin/startups/invoices/${invoice.number}`,
						body()
					)
				: api.post<{ number: number }>("/api/support/admin/startups/invoices", {
						...body(),
						orderNumber: Number(v.orderNumber),
					}),
		{
			onSuccess: (r) => {
				router.push(`/admin/support/invoices/${r.number}` as Route);
				router.refresh();
			},
			success: invoice
				? "Invoice updated."
				: "Invoice issued and the sponsor was notified.",
		}
	);
	const notify = useSubmit(
		() =>
			api.post(
				`/api/support/admin/startups/invoices/${invoice?.number}/notify-paid`
			),
		{ success: "Payment notification sent." }
	);
	return (
		<form
			onSubmit={(e) => {
				e.preventDefault();
				save.mutate(undefined);
			}}
		>
			<FieldGroup>
				{orders ? (
					<Field>
						<FieldLabel htmlFor="i-order">Sponsor</FieldLabel>
						<NativeSelect
							id="i-order"
							onChange={(e) => set("orderNumber")(e.target.value)}
							required
							value={v.orderNumber}
						>
							{orders.map((o) => (
								<option key={o.id} value={o.number}>
									#{o.number} {o.hostname || "—"} - {o.gamemode} ({o.region})
								</option>
							))}
						</NativeSelect>
						<FieldDescription>Only active sponsored servers.</FieldDescription>
					</Field>
				) : null}
				<div className="grid gap-4 sm:grid-cols-2">
					<Field>
						<FieldLabel htmlFor="i-item">Item ID</FieldLabel>
						<Input
							id="i-item"
							onChange={(e) => set("itemId")(e.target.value)}
							required
							value={v.itemId}
						/>
					</Field>
					<Field>
						<FieldLabel htmlFor="i-price">Price (USD)</FieldLabel>
						<Input
							id="i-price"
							min={0}
							onChange={(e) => set("price")(e.target.value)}
							required
							step="0.01"
							type="number"
							value={v.price}
						/>
					</Field>
				</div>
				<Field>
					<FieldLabel htmlFor="i-desc">Description</FieldLabel>
					<Input
						id="i-desc"
						onChange={(e) => set("description")(e.target.value)}
						placeholder="Server Sponsor (Frankfurt, Germany)"
						required
						value={v.description}
					/>
				</Field>
				<div className="grid gap-4 sm:grid-cols-2">
					<Field>
						<FieldLabel htmlFor="i-paid">Transaction date (UTC)</FieldLabel>
						<div className="flex gap-2">
							<Input
								id="i-paid"
								onChange={(e) => set("paidAt")(e.target.value)}
								type="datetime-local"
								value={v.paidAt}
							/>
							<Button
								onClick={() => set("paidAt")(toUtcInputValue(new Date()))}
								type="button"
								variant="outline"
							>
								Now
							</Button>
						</div>
						<FieldDescription>Empty = unpaid.</FieldDescription>
					</Field>
					<Field>
						<FieldLabel htmlFor="i-txid">Transaction ID</FieldLabel>
						<Input
							id="i-txid"
							onChange={(e) => set("txId")(e.target.value)}
							value={v.txId}
						/>
					</Field>
					<Field>
						<FieldLabel htmlFor="i-gateway">Gateway</FieldLabel>
						<NativeSelect
							id="i-gateway"
							onChange={(e) => set("txGateway")(e.target.value)}
							value={v.txGateway}
						>
							{GATEWAYS.map((g) => (
								<option key={g} value={g}>
									{g}
								</option>
							))}
						</NativeSelect>
					</Field>
					<Field>
						<FieldLabel htmlFor="i-amount">Amount received</FieldLabel>
						<div className="flex gap-2">
							<Input
								id="i-amount"
								onChange={(e) => set("txAmount")(e.target.value)}
								placeholder="4 Mann Co. Supply Crate Keys"
								value={v.txAmount}
							/>
							<Button
								onClick={() => set("txAmount")("4 Mann Co. Supply Crate Keys")}
								type="button"
								variant="outline"
							>
								Keys
							</Button>
						</div>
					</Field>
				</div>
				<Field>
					<FieldLabel htmlFor="i-status">Status</FieldLabel>
					<NativeSelect
						id="i-status"
						onChange={(e) => set("status")(e.target.value)}
						value={v.status}
					>
						{STATUSES.map((s) => (
							<option key={s} value={s}>
								{s.replace("_", " ")}
							</option>
						))}
					</NativeSelect>
				</Field>
				<div className="flex flex-wrap justify-end gap-2">
					{invoice ? (
						<Button
							disabled={notify.isPending}
							onClick={() => notify.mutate(undefined)}
							type="button"
							variant="outline"
						>
							Send notification for successful payment
						</Button>
					) : null}
					<Button disabled={save.isPending} type="submit">
						{invoice ? "Update" : "Issue invoice"}
					</Button>
				</div>
			</FieldGroup>
		</form>
	);
}

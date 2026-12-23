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
import { OptionSelect } from "@hype/ui/components/option-select";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useSubmit } from "@/components/support/use-submit";
import { useZonedInput } from "@/hooks/use-zoned-input";
import { api } from "@/lib/api-client";
import { zonePlace } from "@/lib/zone";

const STATUSES: InvoiceStatus[] = [
	"pending_payment",
	"paid",
	"pending_setup",
	"expired",
	"cancelled",
];
const GATEWAYS = ["-", "Steam", "Paypal"] as const;

/** A server's own price: what it was ordered at (live Alchemy price, #672). */
const priceOf = (order: SponsoredServer | undefined) =>
	order ? (order.amountCents / 100).toFixed(2) : "";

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
		price: invoice
			? (invoice.priceCents / 100).toFixed(2)
			: priceOf(orders?.[0]),
		status: invoice?.status ?? ("pending_payment" as InvoiceStatus),
		txAmount: invoice?.txAmount ?? "",
		txGateway: invoice?.txGateway ?? "-",
		txId: invoice?.txId ?? "",
	});
	const paid = useZonedInput(invoice?.paidAt);
	const set = (k: keyof typeof v) => (value: string) =>
		setV((s) => ({ ...s, [k]: value }));
	const body = () => ({
		description: v.description,
		itemId: v.itemId,
		paidAt: paid.iso,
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
						<OptionSelect
							id="i-order"
							onValueChange={(orderNumber) =>
								setV((s) => ({
									...s,
									orderNumber,
									price: priceOf(
										orders.find((o) => String(o.number) === orderNumber)
									),
								}))
							}
							options={orders.map((o) => ({
								label: `#${o.number} ${o.hostname || "—"} - ${o.gamemode} (${o.region})`,
								value: String(o.number),
							}))}
							required
							value={v.orderNumber}
						/>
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
						<FieldLabel htmlFor="i-paid">
							Transaction date ({zonePlace(paid.zone)})
						</FieldLabel>
						<div className="flex gap-2">
							<Input
								id="i-paid"
								onChange={(e) => paid.onChange(e.target.value)}
								type="datetime-local"
								value={paid.value}
							/>
							<Button
								onClick={() => paid.setInstant(new Date())}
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
						<OptionSelect
							id="i-gateway"
							onValueChange={set("txGateway")}
							options={GATEWAYS.map((g) => ({ label: g, value: g }))}
							value={v.txGateway}
						/>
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
					<OptionSelect
						id="i-status"
						onValueChange={set("status")}
						options={STATUSES.map((s) => ({
							label: s.replace("_", " "),
							value: s,
						}))}
						value={v.status}
					/>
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

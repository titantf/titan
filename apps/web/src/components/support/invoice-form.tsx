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
import { DateField } from "@/components/core/date-field";
import { gatewayName } from "@/components/support/format";
import { itemOf, priceOf, withOrder } from "@/components/support/invoice-order";
import { invoiceStatusLabel } from "@/components/support/status-badge";
import { useSubmit } from "@/components/support/use-submit";
import { useZonedInput } from "@/hooks/use-zoned-input";
import { api } from "@/lib/api-client";
import { changedFields } from "@/lib/changed-fields";
import { zonePlace } from "@/lib/zone";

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
		itemId: invoice?.itemId ?? itemOf(orders?.[0]),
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
	// Only what this form changed is sent: others may save while it is open.
	const [opened, setOpened] = useState(body);
	const update = async (number: number) => {
		const now = body();
		const changed = changedFields(now, opened);
		if (Object.keys(changed).length > 0) {
			await api.patch(`/api/support/admin/startups/invoices/${number}`, {
				...changed,
				...(changed.status ? { statusWas: opened.status } : {}),
			});
		}
		setOpened(now);
		return { number };
	};
	const save = useSubmit(
		() =>
			invoice
				? update(invoice.number)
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
								setV((s) => withOrder(s, orders, orderNumber))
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
						<FieldDescription>
							Left unpaid for 10 days, an invoice with a plan item such as
							startup_monthly ends the server, unless its next payment is later
							than that.
						</FieldDescription>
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
							<DateField
								id="i-paid"
								kind="datetime"
								onChange={paid.onChange}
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
						<FieldDescription>Leave empty until it is paid.</FieldDescription>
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
							options={GATEWAYS.map((g) => ({
								label: g === "-" ? "None" : gatewayName(g),
								value: g,
							}))}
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
							label: invoiceStatusLabel(s),
							value: s,
						}))}
						value={v.status}
					/>
				</Field>
				<div className="flex flex-wrap justify-end gap-2">
					{invoice ? (
						<Button
							busy={notify.isPending}
							onClick={() => notify.mutate(undefined)}
							type="button"
							variant="outline"
						>
							Send notification for successful payment
						</Button>
					) : null}
					<Button busy={save.isPending} type="submit">
						{invoice ? "Update" : "Issue invoice"}
					</Button>
				</div>
			</FieldGroup>
		</form>
	);
}

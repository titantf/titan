"use client";

import type { ServerStatus, SponsoredServer } from "@hype/contracts/support";
import { Button } from "@hype/ui/components/button";
import {
	Field,
	FieldDescription,
	FieldGroup,
	FieldLabel,
	FieldLegend,
	FieldSet,
} from "@hype/ui/components/field";
import { Input } from "@hype/ui/components/input";
import { OptionSelect } from "@hype/ui/components/option-select";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { DateField } from "@/components/core/date-field";
import { ReasonDialog } from "@/components/core/reason-dialog";
import { useSubmit } from "@/components/support/use-submit";
import { useHydrated } from "@/hooks/use-hydrated";
import { useZonedInput } from "@/hooks/use-zoned-input";
import { api } from "@/lib/api-client";
import { changedFields } from "@/lib/changed-fields";
import { formatUtcDateTime, formatViewerDateTime } from "@/lib/utc";
import { zonePlace } from "@/lib/zone";

const STATUSES: [ServerStatus, string][] = [
	["active", "Active"],
	["pending_setup", "Pending setup"],
	["pending_payment", "Pending payment"],
	["pending_cancellation", "Pending cancellation"],
	["expired", "Expired"],
	["cancelled", "Cancelled"],
];

/** Legacy external/admin/_edit_server.php: server info + billing date. */
export function ServerEditForm({
	server,
	regions,
	nextCycleAt,
}: {
	server: SponsoredServer;
	regions: string[];
	nextCycleAt: string;
}) {
	const router = useRouter();
	const [v, setV] = useState({
		customIp: server.customIp,
		gamemode: server.gamemode,
		hostname: server.hostname,
		ip: server.ip,
		region: server.region,
		slots: String(server.slots || ""),
		status: server.status,
	});
	const body = () => ({ ...v, slots: Number(v.slots) });
	// Only what this form changed is sent: others may save while it is open.
	const [opened, setOpened] = useState(body);
	const next = useZonedInput(server.nextPaymentAt);
	// UTC first, so the server's text and the first one here are the same.
	const dateTime = useHydrated() ? formatViewerDateTime : formatUtcDateTime;
	const set = (k: keyof typeof v) => (value: string) =>
		setV((s) => ({ ...s, [k]: value }));
	const base = `/api/support/admin/startups/servers/${server.number}`;
	const refresh = () => router.refresh();
	const save = useSubmit(
		async () => {
			const now = body();
			const changed = changedFields(now, opened);
			if (Object.keys(changed).length > 0) {
				await api.patch(base, {
					...changed,
					...(changed.status ? { statusWas: opened.status } : {}),
				});
			}
			setOpened(now);
		},
		{ onSuccess: refresh, success: "The server was successfully updated." }
	);
	const billing = useSubmit(
		() =>
			api.post(`${base}/billing`, {
				nextPaymentAt: next.iso ?? "",
			}),
		{ onSuccess: refresh, success: "Next payment date updated." }
	);
	const advance = useSubmit(
		(reason: string) =>
			api.post<SponsoredServer>(`${base}/billing`, {
				advance: true,
				expected: server.nextPaymentAt,
				reason,
			}),
		{
			onSuccess: (r) => {
				next.setInstant(r.nextPaymentAt);
				refresh();
			},
			success: "Advanced to the next billing cycle.",
		}
	);
	const regionOptions = regions.includes(server.region)
		? regions
		: [server.region, ...regions];
	return (
		<div className="space-y-8">
			<form
				onSubmit={(e) => {
					e.preventDefault();
					save.mutate(undefined);
				}}
			>
				<FieldSet>
					<FieldLegend>Server info</FieldLegend>
					<FieldGroup>
						<div className="grid gap-4 sm:grid-cols-2">
							<Field>
								<FieldLabel htmlFor="s-region">Region</FieldLabel>
								<OptionSelect
									id="s-region"
									onValueChange={set("region")}
									options={regionOptions.map((r) => ({ label: r, value: r }))}
									value={v.region}
								/>
							</Field>
							<Field>
								<FieldLabel htmlFor="s-gamemode">Gamemode</FieldLabel>
								<Input
									id="s-gamemode"
									onChange={(e) => set("gamemode")(e.target.value)}
									required
									value={v.gamemode}
								/>
							</Field>
							<Field>
								<FieldLabel htmlFor="s-ip">IP</FieldLabel>
								<Input
									id="s-ip"
									onChange={(e) => set("ip")(e.target.value)}
									placeholder="207.148.79.248:27015"
									value={v.ip}
								/>
							</Field>
							<Field>
								<FieldLabel htmlFor="s-customip">Custom IP</FieldLabel>
								<Input
									id="s-customip"
									onChange={(e) => set("customIp")(e.target.value)}
									placeholder="sg.slender.example.com"
									value={v.customIp}
								/>
							</Field>
							<Field>
								<FieldLabel htmlFor="s-hostname">
									Hostname (Sponsor ID)
								</FieldLabel>
								<Input
									id="s-hostname"
									onChange={(e) => set("hostname")(e.target.value)}
									placeholder="s72.titan"
									value={v.hostname}
								/>
							</Field>
							<Field>
								<FieldLabel htmlFor="s-slots">Player slots</FieldLabel>
								<Input
									id="s-slots"
									min={1}
									onChange={(e) => set("slots")(e.target.value)}
									required
									type="number"
									value={v.slots}
								/>
							</Field>
						</div>
						<Field>
							<FieldLabel htmlFor="s-status">Status</FieldLabel>
							<OptionSelect
								id="s-status"
								onValueChange={set("status")}
								options={STATUSES.map(([value, label]) => ({ label, value }))}
								value={v.status}
							/>
						</Field>
						<div className="flex justify-end">
							<Button busy={save.isPending} type="submit">
								Update
							</Button>
						</div>
					</FieldGroup>
				</FieldSet>
			</form>
			<FieldSet>
				<FieldLegend>Billing</FieldLegend>
				<FieldGroup>
					<Field>
						<FieldLabel htmlFor="s-next">
							Next payment ({zonePlace(next.zone)})
						</FieldLabel>
						<div className="flex flex-wrap gap-2">
							<DateField
								className="max-w-64"
								id="s-next"
								kind="datetime"
								onChange={next.onChange}
								required
								value={next.value}
							/>
							<Button
								onClick={() => next.setInstant(new Date())}
								type="button"
								variant="outline"
							>
								Now
							</Button>
							<Button
								busy={billing.isPending}
								disabled={!next.iso}
								onClick={() => billing.mutate(undefined)}
								type="button"
							>
								Update billing
							</Button>
						</div>
						<FieldDescription>
							Currently {dateTime(server.nextPaymentAt)}.
						</FieldDescription>
					</Field>
					<div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-tint p-3 text-sm">
						<span className="text-muted-foreground">
							Mark the current cycle as paid: move the next payment by one{" "}
							{server.plan.toLowerCase()} period, to {dateTime(nextCycleAt)}.
						</span>
						<ReasonDialog
							confirmLabel="Advance"
							description="Pushes the next payment by one billing period. Note the payment this covers."
							onConfirm={(reason) => advance.mutateAsync(reason)}
							title="Advance to the next billing cycle?"
							trigger={
								<Button
									busy={advance.isPending}
									type="button"
									variant="outline"
								/>
							}
						>
							Next billing cycle
						</ReasonDialog>
					</div>
				</FieldGroup>
			</FieldSet>
		</div>
	);
}

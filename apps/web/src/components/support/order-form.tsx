"use client";

import type { StartupMeta } from "@hype/contracts/support";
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
import { Textarea } from "@hype/ui/components/textarea";
import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useSubmit } from "@/components/support/use-submit";
import { useFormErrors } from "@/hooks/use-form-errors";
import { useKeptAttempt } from "@/hooks/use-kept-attempt";
import { useSessionDraft } from "@/hooks/use-session-draft";
import { api, outcomeUncertain } from "@/lib/api-client";
import { usd } from "./format";
import { hostingText } from "./sponsored-price";

const PLAN_LABEL = {
	Annually: "Annually",
	Biannually: "Biannually",
	Monthly: "Monthly",
};

/** Spaces alone pass the browser's own check. */
const filled = (text: string) =>
	text.trim() ? null : "This field is required.";

const EMPTY = {
	files: "",
	gamemode: "",
	plan: "Monthly",
	region: "",
	settings: "",
	slots: "24",
};

/**
 * Sponsored server order (legacy order.php: Server → Customization → Confirm).
 * Kept in this tab until it is placed; then its invoice opens (#2065).
 */
export function OrderForm({
	meta,
	userId,
}: {
	meta: StartupMeta;
	userId: string;
}) {
	const router = useRouter();
	const form = useFormErrors();
	// The same order again after a lost answer, also after a refresh, opens the
	// first one: it is never placed and billed twice.
	const attempt = useKeptAttempt(`titan:server-order-sent:${userId}`);
	const [draft, setDraft, clearDraft] = useSessionDraft(
		`titan:server-order-draft:${userId}`,
		EMPTY
	);
	const change = (next: Partial<typeof EMPTY>) =>
		setDraft((now) => ({ ...now, ...next }));
	const { files, gamemode, settings, slots } = draft;
	// A kept plan or region may be gone from the lists since.
	const plan = meta.plans.find((p) => p.id === draft.plan)?.id ?? "Monthly";
	const region = meta.regions.includes(draft.region) ? draft.region : "";
	const pickGamemode = (name: string) => {
		change({ gamemode: name });
		form.clear("o-gamemode");
	};
	const submit = useSubmit(
		() =>
			attempt.send({ files, gamemode, plan, region, settings, slots }, (init) =>
				api.post<{ number: number; invoiceNumber: number }>(
					"/api/support/startups/orders",
					{ files, gamemode, plan, region, settings, slots },
					init
				)
			),
		{
			onSuccess: (r) => {
				clearDraft();
				router.push(
					// 0: a replayed order whose invoice is gone.
					(r.invoiceNumber > 0
						? `/servers/sponsored/invoices/${r.invoiceNumber}?created=1`
						: "/servers/sponsored/billing?created=1") as Route
				);
			},
			success: (r) =>
				`Order #${r.number} placed. Invoice #${r.invoiceNumber} must be paid within 10 days.`,
		}
	);
	return (
		<form
			className="space-y-8"
			noValidate
			onSubmit={form.onSubmit(
				() => submit.mutate(undefined),
				() => ({ "o-files": filled(files), "o-gamemode": filled(gamemode) })
			)}
		>
			<FieldSet>
				<FieldLegend>1 · Server</FieldLegend>
				<FieldGroup>
					<Field>
						<FieldLabel>Plan</FieldLabel>
						<div className="grid gap-2 sm:grid-cols-3">
							{meta.plans.map((p) => (
								<button
									aria-pressed={plan === p.id}
									className={cn(
										"rounded-lg bg-tint p-3 text-left transition-colors hover:bg-tint-strong",
										plan === p.id && "ring-1 ring-foreground"
									)}
									key={p.id}
									onClick={() => change({ plan: p.id })}
									type="button"
								>
									<div className="font-medium text-sm">{PLAN_LABEL[p.id]}</div>
									<div className="font-mono text-lg">{usd(p.cents)}</div>
									<div className="text-muted-foreground text-xs">
										{p.keys ? `or ${p.keys} keys · ` : ""}
										{p.months} {p.months === 1 ? "month" : "months"}
									</div>
								</button>
							))}
						</div>
						<FieldDescription>
							Your server runs on a {hostingText(meta)} plan and costs what that
							plan costs. Each month comes with a month of Titan+, for yourself
							or to gift to a friend.
						</FieldDescription>
					</Field>
					<div className="grid gap-4 sm:grid-cols-2">
						<Field>
							<FieldLabel htmlFor="o-region">Region</FieldLabel>
							<OptionSelect
								id="o-region"
								onValueChange={(next) => {
									change({ region: next });
									form.clear("o-region");
								}}
								options={meta.regions.map((r) => ({ label: r, value: r }))}
								placeholder="Select a region"
								required
								value={region}
								{...form.invalid("o-region")}
							/>
							{form.error("o-region")}
						</Field>
						<Field>
							<FieldLabel htmlFor="o-slots">Player slots</FieldLabel>
							<Input
								id="o-slots"
								max={32}
								min={1}
								onChange={(e) => {
									change({ slots: e.target.value });
									form.clear("o-slots");
								}}
								required
								type="number"
								value={slots}
								{...form.invalid("o-slots")}
							/>
							{form.error("o-slots")}
							<FieldDescription>
								No difference in cost. Maximum 32 for PvP and 10 for MvM.
							</FieldDescription>
						</Field>
					</div>
					<Field>
						<FieldLabel htmlFor="o-gamemode">Gamemode</FieldLabel>
						<Input
							id="o-gamemode"
							maxLength={100}
							onChange={(e) => pickGamemode(e.target.value)}
							placeholder="Freak Fortress"
							required
							value={gamemode}
							{...form.invalid("o-gamemode")}
						/>
						{form.error("o-gamemode")}
						<FieldDescription>
							The gamemode must already exist with an accessible codebase. Need
							ideas? We'd love help hosting:{" "}
							{meta.suggestions.map((s, i) => (
								<span key={s.name}>
									<button
										className="underline underline-offset-2 hover:text-foreground"
										onClick={() => pickGamemode(s.name)}
										type="button"
									>
										{s.name}
									</button>
									{s.note ? ` (${s.note})` : ""}
									{i < meta.suggestions.length - 1 ? ", " : "."}
								</span>
							))}
						</FieldDescription>
					</Field>
				</FieldGroup>
			</FieldSet>

			<FieldSet>
				<FieldLegend>2 · Customization</FieldLegend>
				<FieldGroup>
					<Field>
						<FieldLabel htmlFor="o-files">Plugins, assets, maps</FieldLabel>
						<Textarea
							className="font-mono text-xs"
							id="o-files"
							maxLength={8000}
							onChange={(e) => {
								change({ files: e.target.value });
								form.clear("o-files");
							}}
							placeholder={
								"Plugins:\n 1. FF2 Unofficial 1.20.2\n\nMaps:\nvsh_2fortdesk_v8\nvsh_manncohq_v14"
							}
							required
							rows={8}
							value={files}
							{...form.invalid("o-files")}
						/>
						{form.error("o-files")}
						<FieldDescription>
							List all maps, assets (materials, models, sounds) and plugin /
							config files required. For private plugins, include them here.
						</FieldDescription>
					</Field>
					<Field>
						<FieldLabel htmlFor="o-settings">
							Server settings (optional)
						</FieldLabel>
						<Textarea
							className="font-mono text-xs"
							id="o-settings"
							maxLength={8000}
							onChange={(e) => change({ settings: e.target.value })}
							placeholder={"mp_timelimit 45\nmp_waitingforplayers_time 60"}
							rows={5}
							value={settings}
						/>
					</Field>
				</FieldGroup>
			</FieldSet>

			<FieldSet>
				<FieldLegend>3 · Confirm</FieldLegend>
				<p className="text-muted-foreground text-sm">
					By placing an order, you agree that you have read the{" "}
					<Link className="underline" href="/servers/sponsored#faq">
						sponsored servers FAQ
					</Link>{" "}
					and understand what this programme is about, including its
					limitations. There are no refunds. We accept PayPal (USD) and Steam
					trade offers (keys). The order is cancelled if not paid within 10
					days.
				</p>
				{form.summary()}
				{submit.error && outcomeUncertain(submit.error) ? (
					<p className="text-destructive text-sm">
						No answer came back, so your order may already be placed. Send it
						again as it is and you get that same order, never a second one. You
						can also look in{" "}
						<Link className="underline" href="/servers/sponsored/billing">
							Billing
						</Link>
						.
					</p>
				) : null}
				<div className="flex justify-end">
					<Button busy={submit.isPending} type="submit">
						{submit.isPending ? "Placing order…" : "Create order"}
					</Button>
				</div>
			</FieldSet>
		</form>
	);
}

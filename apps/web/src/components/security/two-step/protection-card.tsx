"use client";

import { Badge } from "@hype/ui/components/badge";
import { Switch } from "@hype/ui/components/switch";
import type { ReactNode } from "react";

import type { Option } from "@/components/core/options";
import { OptionSelect, SettingsCard } from "@/components/core/setting-controls";
import { formatCredits } from "@/lib/format";

import { RECOVERY_WAIT_DAYS, REMEMBER_DAYS } from "./prompt-state";
import type { ProtectionChoices } from "./protection";
import {
	DEFAULT_PROTECTION,
	FRESH_FOR_MS,
	PROTECTION_ROWS,
	SALE_AMOUNTS,
} from "./protection";

const SALE_OPTIONS: Option[] = SALE_AMOUNTS.map((cents) => ({
	label: cents === 0 ? "Every sale" : `Worth ${formatCredits(cents)} or more`,
	value: cents,
}));

const ALWAYS = <Badge variant="secondary">Always</Badge>;

/**
 * One check: what it is and why, with its control on the right, also on a
 * phone (the shared SettingRow puts the control under the text there, which
 * makes a list of switches hard to scan). `extra` (the amount) sits left of
 * the control on a wide screen and under the text on a phone.
 */
function CheckRow({
	label,
	why,
	extra,
	children,
}: {
	label: string;
	why: string;
	extra?: ReactNode;
	children: ReactNode;
}) {
	return (
		<div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 py-3 sm:grid-cols-[minmax(0,1fr)_auto_auto]">
			<div className="min-w-0 space-y-0.5">
				<p className="font-medium text-sm">{label}</p>
				<p className="text-muted-foreground text-xs">{why}</p>
			</div>
			{extra ? (
				<div className="order-3 col-span-2 sm:order-none sm:col-span-1">
					{extra}
				</div>
			) : null}
			<div className="sm:col-start-3">{children}</div>
		</div>
	);
}

/**
 * "What asks for a code": the checks nobody can switch off, then one switch
 * per action that moves items or credits away, each with its reason. The
 * parent decides whether a change needs a code first (`lowersProtection`).
 */
export function ProtectionCard({
	choices,
	disabled = false,
	onChange,
}: {
	choices: ProtectionChoices;
	disabled?: boolean;
	onChange: (next: ProtectionChoices) => void;
}) {
	return (
		<SettingsCard
			description={`Things a thief would do first. After a correct code, this device is not asked again for ${FRESH_FOR_MS / 60_000} minutes, so a trading session asks once.`}
			id="protection"
			title="What asks for a code"
		>
			<CheckRow
				label="Signing in on a new device"
				why="Unless you chose to remember the device."
			>
				{ALWAYS}
			</CheckRow>
			{PROTECTION_ROWS.map((row) => (
				<CheckRow
					extra={
						row.key === "marketSales" && choices.marketSales ? (
							<OptionSelect
								aria-label="Ask for market sales"
								className="min-w-44"
								disabled={disabled}
								onChange={(value) =>
									onChange({ ...choices, marketSaleFromCents: Number(value) })
								}
								options={SALE_OPTIONS}
								value={choices.marketSaleFromCents}
							/>
						) : undefined
					}
					key={row.key}
					label={row.label}
					why={row.why}
				>
					<Switch
						aria-label={row.label}
						checked={choices[row.key]}
						disabled={disabled}
						onCheckedChange={(next) =>
							onChange({ ...choices, [row.key]: next })
						}
					/>
				</CheckRow>
			))}
			<CheckRow
				label="Changing these settings"
				why="Turning two-step verification off, making new backup codes, or switching off one of the checks above."
			>
				{ALWAYS}
			</CheckRow>
		</SettingsCard>
	);
}

const CHANGES = [
	{
		label: "A new device asks for a code",
		why: `Signing in somewhere we have not seen you needs a code from your phone. A device that is yours can be remembered for ${REMEMBER_DAYS} days.`,
	},
	{
		label: "Risky actions ask for a code",
		why: `Withdrawals, trades, a new Steam trade URL and market sales worth ${formatCredits(DEFAULT_PROTECTION.marketSaleFromCents)} or more. You choose which, after you turn it on.`,
	},
	{
		label: "You get 10 backup codes",
		why: `For the day your phone is lost or broken. Each works once. Without phone and codes, support can remove two-step verification after a ${RECOVERY_WAIT_DAYS}-day wait.`,
	},
] as const;

/** Shown while it is off: what turning it on will change, before any click. */
export function WhatChangesCard() {
	return (
		<SettingsCard title="What changes when it is on">
			{CHANGES.map((change) => (
				<div className="space-y-0.5 py-3" key={change.label}>
					<p className="font-medium text-sm">{change.label}</p>
					<p className="max-w-[80ch] text-muted-foreground text-xs">
						{change.why}
					</p>
				</div>
			))}
		</SettingsCard>
	);
}

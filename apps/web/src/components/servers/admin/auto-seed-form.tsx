"use client";

import {
	AUTO_SEED_DEFAULT_RULES,
	type AutoSeedRules,
	autoSeedRulesSchema,
} from "@hype/contracts/auto-seed";
import { Button } from "@hype/ui/components/button";
import { Card, CardContent } from "@hype/ui/components/card";
import {
	Field,
	FieldDescription,
	FieldError,
	FieldGroup,
	FieldLabel,
	FieldLegend,
	FieldSet,
} from "@hype/ui/components/field";
import { Input } from "@hype/ui/components/input";
import { Switch } from "@hype/ui/components/switch";
import { useState } from "react";
import { ruleProblems } from "./rule-problems";
import { useRulesSave } from "./use-rules-save";

type NumberKey = Exclude<keyof AutoSeedRules, "enabled">;

const NUMBERS: readonly (readonly [NumberKey, string, string])[] = [
	[
		"busyPercent",
		"Full enough (%)",
		"A server needs no help from this share of its slots. AFK players and bots do not count.",
	],
	[
		"boostMaxPercent",
		"XP boost on an empty server (%)",
		"Of the Time Played XP, before other boosts. It falls to 0 when the server is full enough.",
	],
	[
		"boostDailyXp",
		"XP boost limit a day",
		"Most boost XP one account gets per UTC day.",
	],
	["minStayMinutes", "Shortest stay (minutes)", "Before the next move."],
	["maxMovesPerHour", "Moves an hour", "Most moves of one account."],
	[
		"maxSeedersPerServer",
		"Auto seed players per server",
		"Players on their way count too.",
	],
	["maxPingMs", "Highest ping (ms)", "Servers above it are left out."],
	[
		"reserveSeconds",
		"Place kept (seconds)",
		"For a player on the way to the server.",
	],
];

/** Every number of Auto seed (#1691); the limits are the contract's own. */
export function AutoSeedForm({
	queryKey,
	rules,
}: {
	queryKey: readonly string[];
	rules: AutoSeedRules;
}) {
	// What staff touched; the rest follows the stored value.
	const [flag, setFlag] = useState<boolean>();
	const enabled = flag ?? rules.enabled;
	const [patch, setPatch] = useState<Partial<Record<NumberKey, string>>>({});
	const text = (key: NumberKey) => patch[key] ?? String(rules[key]);
	const parsed = autoSeedRulesSchema.safeParse({
		enabled,
		...Object.fromEntries(
			NUMBERS.map(([key]) => [
				key,
				text(key).trim() === "" ? Number.NaN : Number(text(key)),
			])
		),
	});
	const wrong = ruleProblems(parsed.error);
	const save = useRulesSave({
		block: "autoSeed",
		onSaved: () => {
			setFlag(undefined);
			setPatch({});
		},
		queryKey,
		rules,
	});
	return (
		<Card>
			<CardContent>
				<form
					onSubmit={(e) => {
						e.preventDefault();
						if (parsed.success) {
							save.mutate(parsed.data);
						}
					}}
				>
					<FieldSet>
						<FieldLegend>Auto seed</FieldLegend>
						<FieldDescription>
							AFK players who opted in move to the server that needs players
							most, for more XP.
						</FieldDescription>
						<FieldGroup>
							<Field orientation="horizontal">
								<Switch
									checked={enabled}
									id="cfg-autoSeed-enabled"
									onCheckedChange={(on) =>
										setFlag(on === rules.enabled ? undefined : on)
									}
								/>
								<FieldLabel htmlFor="cfg-autoSeed-enabled">
									Move players and pay the boost
								</FieldLabel>
							</Field>
							{NUMBERS.map(([key, label, hint]) => (
								<Field data-invalid={wrong.has(key) || undefined} key={key}>
									<FieldLabel htmlFor={`cfg-autoSeed-${key}`}>
										{label}
									</FieldLabel>
									<Input
										aria-describedby={
											wrong.has(key) ? `cfg-autoSeed-${key}-error` : undefined
										}
										aria-invalid={wrong.has(key) || undefined}
										id={`cfg-autoSeed-${key}`}
										inputMode="numeric"
										onChange={(e) =>
											setPatch((p) => ({ ...p, [key]: e.target.value }))
										}
										type="number"
										value={text(key)}
									/>
									<FieldDescription>
										{hint} Normally {AUTO_SEED_DEFAULT_RULES[key]}.
									</FieldDescription>
									<FieldError id={`cfg-autoSeed-${key}-error`}>
										{wrong.get(key)}
									</FieldError>
								</Field>
							))}
							<Button
								busy={save.isPending}
								disabled={
									!parsed.success ||
									(enabled === rules.enabled && Object.keys(patch).length === 0)
								}
								type="submit"
							>
								Save Auto seed
							</Button>
						</FieldGroup>
					</FieldSet>
				</form>
			</CardContent>
		</Card>
	);
}

"use client";

import {
	WELCOME_BOOST_DEFAULT_RULES,
	type WelcomeBoostRules,
	welcomeBoostRulesSchema,
} from "@hype/contracts/welcome-boost";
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

type FlagKey = "creditsOn" | "enabled";
type NumberKey = Exclude<keyof WelcomeBoostRules, FlagKey>;

const NUMBERS: readonly (readonly [NumberKey, string, string])[] = [
	["newPercent", "New player: extra XP (%)", "Added to the other boosts."],
	["newDays", "New player: days", "From the first join on a game server."],
	[
		"newCreditPercent",
		"New player: extra credits (%)",
		"On credits earned by playing, for the same days.",
	],
	[
		"startCredits",
		"New player: credits to start ($)",
		"Once per Steam account. They can't be sent or traded until the boost ends.",
	],
	[
		"startMinutes",
		"New player: minutes of play first",
		"Active play on our servers before the credits arrive. AFK time doesn't count.",
	],
	[
		"returningPercent",
		"Returning player: extra XP (%)",
		"Added to the other boosts.",
	],
	[
		"returningDays",
		"Returning player: days",
		"From the join that brings them back.",
	],
	[
		"breakDays",
		"Returning after (days)",
		"Days without a game on our servers. The next boost needs another break this long.",
	],
];

/** Every number of the welcome boost (#1716); the limits are the contract's own. */
export function WelcomeBoostForm({
	queryKey,
	rules,
}: {
	queryKey: readonly string[];
	rules: WelcomeBoostRules;
}) {
	// What staff touched; the rest follows the stored values.
	const [flags, setFlags] = useState<Partial<Record<FlagKey, boolean>>>({});
	const enabled = flags.enabled ?? rules.enabled;
	const creditsOn = flags.creditsOn ?? rules.creditsOn;
	const turn = (key: FlagKey) => (on: boolean) =>
		setFlags((f) => ({ ...f, [key]: on === rules[key] ? undefined : on }));
	const [patch, setPatch] = useState<Partial<Record<NumberKey, string>>>({});
	const text = (key: NumberKey) => patch[key] ?? String(rules[key]);
	const parsed = welcomeBoostRulesSchema.safeParse({
		creditsOn,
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
		block: "welcomeBoost",
		onSaved: () => {
			setFlags({});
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
						<FieldLegend>Welcome boost</FieldLegend>
						<FieldDescription>
							Extra XP for new players and for players who come back after a
							long break. Boosts already given keep their numbers and their end.
						</FieldDescription>
						<FieldGroup>
							<Field orientation="horizontal">
								<Switch
									checked={enabled}
									id="cfg-welcomeBoost-enabled"
									onCheckedChange={turn("enabled")}
								/>
								<FieldLabel htmlFor="cfg-welcomeBoost-enabled">
									Give the boost
								</FieldLabel>
							</Field>
							<Field orientation="horizontal">
								<Switch
									checked={creditsOn}
									id="cfg-welcomeBoost-creditsOn"
									onCheckedChange={turn("creditsOn")}
								/>
								<FieldLabel htmlFor="cfg-welcomeBoost-creditsOn">
									Give new players credits too
								</FieldLabel>
							</Field>
							{NUMBERS.map(([key, label, hint]) => (
								<Field data-invalid={wrong.has(key) || undefined} key={key}>
									<FieldLabel htmlFor={`cfg-welcomeBoost-${key}`}>
										{label}
									</FieldLabel>
									<Input
										aria-describedby={
											wrong.has(key)
												? `cfg-welcomeBoost-${key}-error`
												: undefined
										}
										aria-invalid={wrong.has(key) || undefined}
										id={`cfg-welcomeBoost-${key}`}
										inputMode="numeric"
										onChange={(e) =>
											setPatch((p) => ({ ...p, [key]: e.target.value }))
										}
										type="number"
										value={text(key)}
									/>
									<FieldDescription>
										{hint} Normally {WELCOME_BOOST_DEFAULT_RULES[key]}.
									</FieldDescription>
									<FieldError id={`cfg-welcomeBoost-${key}-error`}>
										{wrong.get(key)}
									</FieldError>
								</Field>
							))}
							<Button
								busy={save.isPending}
								disabled={
									!parsed.success ||
									(enabled === rules.enabled &&
										creditsOn === rules.creditsOn &&
										Object.keys(patch).length === 0)
								}
								type="submit"
							>
								Save welcome boost
							</Button>
						</FieldGroup>
					</FieldSet>
				</form>
			</CardContent>
		</Card>
	);
}

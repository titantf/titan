"use client";

import { plainText } from "@hype/contracts/colour-codes";
import { TRADE_POST_MAX_WANTS } from "@hype/contracts/trade-post-limits";
import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { Label } from "@hype/ui/components/label";
import { Switch } from "@hype/ui/components/switch";
import { XIcon } from "lucide-react";
import type { ReactNode } from "react";
import { ColouredText } from "@/components/name-tags/coloured-text";

import { ItemImage } from "../item-tile";
import { ItemSearch } from "./item-search";
import type { PostDraft } from "./post-draft";
import { wantCount } from "./post-draft";

const NON_DIGITS = /\D/gu;

/** A labelled amount field (credits in dollars, gems as a whole number). */
export function AmountField({
	id,
	label,
	value,
	onChange,
	hint,
	gems = false,
	invalid,
	error,
}: {
	id: string;
	label: string;
	value: string;
	onChange: (value: string) => void;
	hint?: string;
	gems?: boolean;
	invalid?: { "aria-describedby"?: string; "aria-invalid"?: true };
	error?: ReactNode;
}) {
	return (
		<div className="space-y-1.5">
			<Label htmlFor={id}>{label}</Label>
			<Input
				autoComplete="off"
				className="w-full tabular-nums sm:w-40"
				id={id}
				inputMode={gems ? "numeric" : "decimal"}
				onChange={(e) =>
					onChange(
						gems ? e.target.value.replace(NON_DIGITS, "") : e.target.value
					)
				}
				placeholder={gems ? "0" : "0.00"}
				value={value}
				{...invalid}
			/>
			{error}
			{hint ? <p className="text-muted-foreground text-xs">{hint}</p> : null}
		</div>
	);
}

/**
 * The Wants side: specific items from the catalogue, an amount of credits,
 * an amount of gems, and "Open to offers". At most 16 things in total.
 */
export function WantsEditor({
	draft,
	onChange,
	searchId,
	fieldIds,
	errors,
	invalid,
}: {
	draft: PostDraft;
	onChange: (patch: Partial<PostDraft>) => void;
	/** Id of the item search: the form's "want something" error points at it. */
	searchId: string;
	fieldIds: { credits: string; gems: string; offers: string };
	errors: { credits?: ReactNode; gems?: ReactNode; wants?: ReactNode };
	invalid: (id: string) => {
		"aria-describedby"?: string;
		"aria-invalid"?: true;
	};
}) {
	const count = wantCount(draft);
	const full = count >= TRADE_POST_MAX_WANTS;
	const chosen = new Set(draft.wantItems.map((item) => item.id));
	return (
		<div className="space-y-4">
			<div className="flex flex-wrap items-baseline justify-between gap-2">
				<p className="text-muted-foreground text-sm">
					Say what you would take for it. You can list several things.
				</p>
				<p className="text-muted-foreground text-sm tabular-nums">
					{count} of {TRADE_POST_MAX_WANTS}
				</p>
			</div>
			{draft.wantItems.length > 0 ? (
				<ul aria-label="Wanted items" className="space-y-1">
					{draft.wantItems.map((item) => (
						<li
							className="flex items-center gap-2 rounded-lg bg-tint p-1.5"
							key={item.id}
						>
							<ItemImage className="size-9 shrink-0" item={item} />
							<span className="min-w-0 flex-1 truncate text-sm">
								<ColouredText text={item.name} />
								<span className="text-muted-foreground"> {item.quality}</span>
							</span>
							<Button
								aria-label={`Remove ${item.quality} ${plainText(item.name)}`}
								onClick={() =>
									onChange({
										wantItems: draft.wantItems.filter((x) => x.id !== item.id),
									})
								}
								size="icon-sm"
								type="button"
								variant="ghost"
							>
								<XIcon />
							</Button>
						</li>
					))}
				</ul>
			) : null}
			<ItemSearch
				disabled={full}
				exclude={chosen}
				hint={
					full
						? `A post can want at most ${TRADE_POST_MAX_WANTS} things. Remove one to add another.`
						: "Type at least 2 letters of the item name."
				}
				id={searchId}
				label="Add a wanted item"
				onPick={(item) => onChange({ wantItems: [...draft.wantItems, item] })}
			/>
			{errors.wants}
			<div className="flex flex-wrap gap-4">
				<AmountField
					error={errors.credits}
					id={fieldIds.credits}
					invalid={invalid(fieldIds.credits)}
					label="Credits you want ($)"
					onChange={(wantCredits) => onChange({ wantCredits })}
					value={draft.wantCredits}
				/>
				<AmountField
					error={errors.gems}
					gems
					id={fieldIds.gems}
					invalid={invalid(fieldIds.gems)}
					label="Gems you want"
					onChange={(wantGems) => onChange({ wantGems })}
					value={draft.wantGems}
				/>
			</div>
			<div className="flex items-start gap-3 rounded-lg bg-tint p-3">
				<Switch
					checked={draft.wantOffers}
					id={fieldIds.offers}
					onCheckedChange={(wantOffers) => onChange({ wantOffers })}
				/>
				<div className="space-y-0.5">
					<Label htmlFor={fieldIds.offers}>Open to offers</Label>
					<p className="text-muted-foreground text-xs">
						Shows "Open to offers" on the post: you will look at anything, not
						only what is listed above.
					</p>
				</div>
			</div>
		</div>
	);
}

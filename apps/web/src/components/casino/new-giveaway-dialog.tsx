"use client";

import type { CasinoItem } from "@hype/contracts/casino";
import { GUILD_POOL } from "@hype/contracts/guild-pool";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { Input } from "@hype/ui/components/input";
import { Label } from "@hype/ui/components/label";
import { OptionSelect } from "@hype/ui/components/option-select";
import { Textarea } from "@hype/ui/components/textarea";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { type ComponentProps, useState } from "react";

import { AudienceField } from "@/components/guilds/audience-field";
import { useMe } from "@/hooks/use-me";
import { useMyGuild } from "@/hooks/use-my-guild";
import { useKeptDraft } from "@/hooks/use-session-draft";
import { api } from "@/lib/api-client";
import { draftKey } from "@/lib/form-draft";
import { GIVEAWAYS_KEY } from "@/lib/live/query-keys";
import { toast } from "@/lib/toast";

import { formatLength } from "./format";
import { itemsLine, stillThere } from "./pick-limit";
import {
	PoolPicker,
	StakePicker,
	useInvalidateStakeItems,
} from "./stake-picker";
import type { GiveawayOptions } from "./types";

/** Who can enter: everyone, or the members of the host's guild (#6337). */
const EVERYONE = "everyone";
const GUILD = "guild";

/** The words that differ when the prizes are from the guild's prize pool. */
const FROM_INVENTORY = {
	about:
		"Items leave your inventory until a random entrant wins them. If nobody enters, they go back to your inventory.",
	draft: "giveaway-draft",
	placeholder: "I'm rich so I'm sharing it with you guys!",
};
const FROM_POOL = {
	about:
		"A random member of your guild wins items from the prize pool. Members can enter after 24 hours in the guild. You cannot enter it yourself. If nobody wins, the items go back to the pool.",
	draft: "guild-pool-giveaway-draft",
	placeholder: "This week's prize",
};

function EntriesField({
	onChange,
	value,
}: {
	onChange: (value: string) => void;
	value: string;
}) {
	return (
		<div className="space-y-1.5">
			<Label htmlFor="ga-entries">Maximum entries (0 for infinite)</Label>
			<Input
				id="ga-entries"
				inputMode="numeric"
				onChange={(e) => onChange(e.target.value.replace(/\D/g, ""))}
				value={value}
			/>
		</div>
	);
}

/** Prizes out of the prize pool of the guild, or out of the inventory. */
const GiveawayPicker = ({
	pool,
	...props
}: Omit<ComponentProps<typeof StakePicker>, "bulk"> & {
	pool?: readonly CasinoItem[];
}) =>
	pool ? (
		<PoolPicker {...props} bulk items={pool} />
	) : (
		<StakePicker {...props} bulk />
	);

/** How long it can run: a giveaway from the pool at least an hour. */
const lengthsFor = (lengths: readonly number[], fromPool: boolean) =>
	fromPool ? lengths.filter((s) => s >= GUILD_POOL.minLengthSec) : lengths;

export function NewGiveawayDialog({
	open,
	onOpenChange,
	pool,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	/** The prize pool of the viewer's guild: the prizes come from it (#6339). */
	pool?: readonly CasinoItem[];
}) {
	const fromPool = pool !== undefined;
	const words = fromPool ? FROM_POOL : FROM_INVENTORY;
	const router = useRouter();
	const queryClient = useQueryClient();
	const invalidateStakeItems = useInvalidateStakeItems();
	const me = useMe();
	const [title, setTitle] = useState("");
	const [message, setMessage] = useState("");
	const [entries, setEntries] = useState("0");
	const [length, setLength] = useState("3600");
	const [audience, setAudience] = useState(EVERYONE);
	const guild = useMyGuild(open).data?.membership?.guild;
	const guildOnly = fromPool || (Boolean(guild) && audience === GUILD);
	const [picks, setPicks] = useState<CasinoItem[]>([]);
	// Another Officer can give an item of the pool away while this is open.
	const items = pool ? stillThere(picks, pool) : picks;
	// Not the items: they can be sold or traded by the time the player is back.
	const clearDraft = useKeptDraft(
		draftKey(words.draft, me.data?.user.id),
		{ audience, entries, length, message, title },
		(kept) => {
			setTitle(kept.title);
			setMessage(kept.message);
			setEntries(kept.entries);
			setLength(kept.length);
			// A draft from before the choice has none.
			setAudience(kept.audience ?? EVERYONE);
		}
	);
	const options = useQuery({
		enabled: open,
		queryFn: () => api.get<GiveawayOptions>("/api/casino/giveaways/options"),
		queryKey: [...GIVEAWAYS_KEY, "options"],
		staleTime: Number.POSITIVE_INFINITY,
	});
	const create = useMutation({
		mutationFn: () =>
			api.post<{ id: string; number: number }>("/api/casino/giveaways", {
				itemIds: items.map((item) => item.id),
				durationSec: Number(length),
				fromPool: fromPool || undefined,
				guildOnly,
				maxEntries: Number(entries || 0),
				message,
				title,
			}),
		onError: (error) => {
			toast.error(error.message);
			if (fromPool) {
				// A refused item can be gone from the pool: show what is left.
				queryClient.invalidateQueries({ queryKey: GIVEAWAYS_KEY });
			}
		},
		onSuccess: (res) => {
			toast.success(`Giveaway #${res.number} created`);
			setTitle("");
			setMessage("");
			setEntries("0");
			setLength("3600");
			setAudience(EVERYONE);
			setPicks([]);
			clearDraft();
			onOpenChange(false);
			queryClient.invalidateQueries({ queryKey: GIVEAWAYS_KEY });
			invalidateStakeItems();
			router.push(`/arcade/giveaways/${res.id}` as Route);
		},
	});
	const maxEntries = options.data?.maxEntries ?? 99_999_999;
	const maxItems = options.data?.maxItems;
	const entriesValue = Number(entries || 0);
	const tooMany = maxItems !== undefined && items.length > maxItems;
	const picker = { maxItems, onChange: setPicks, picked: items };
	const valid =
		title.trim().length > 0 &&
		items.length > 0 &&
		!tooMany &&
		Number.isInteger(entriesValue) &&
		entriesValue >= 0 &&
		entriesValue <= maxEntries;
	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent className="sm:max-w-3xl">
				<DialogHeader>
					<DialogTitle>New giveaway</DialogTitle>
					<DialogDescription>{words.about}</DialogDescription>
				</DialogHeader>
				<div className="grid gap-3">
					<div className="space-y-1.5">
						<Label htmlFor="ga-title">Title</Label>
						<Input
							id="ga-title"
							maxLength={options.data?.maxTitle ?? 120}
							onChange={(e) => setTitle(e.target.value)}
							placeholder={words.placeholder}
							value={title}
						/>
					</div>
					<div className="space-y-1.5">
						<Label htmlFor="ga-message">Message (Markdown)</Label>
						<Textarea
							id="ga-message"
							maxLength={options.data?.maxMessage ?? 5000}
							onChange={(e) => setMessage(e.target.value)}
							rows={3}
							value={message}
						/>
					</div>
					<div className="grid gap-3 sm:grid-cols-2">
						{fromPool ? null : (
							<EntriesField onChange={setEntries} value={entries} />
						)}
						<div className="space-y-1.5">
							<Label htmlFor="ga-length">Length</Label>
							{/* A bottom drawer on a phone (OptionSelect). */}
							<OptionSelect
								id="ga-length"
								onValueChange={setLength}
								options={lengthsFor(
									options.data?.lengths ?? [Number(length)],
									fromPool
								).map((s) => ({ label: formatLength(s), value: String(s) }))}
								value={length}
							/>
						</div>
					</div>
					{guild && !fromPool ? (
						<AudienceField
							guildOnly={guildOnly}
							id="ga-audience"
							label="Who can enter"
							note="Only members see it, and they can enter after 24 hours in the guild. You can't change this after the start."
							onChange={(own) => setAudience(own ? GUILD : EVERYONE)}
							tag={guild.tag}
						/>
					) : null}
					{open ? <GiveawayPicker {...picker} pool={pool} /> : null}
				</div>
				<DialogFooter className="sm:items-center">
					<Button
						busy={create.isPending}
						disabled={!valid}
						onClick={() => create.mutate()}
					>
						Create
					</Button>
					{/* Last in the column so a phone shows it above the button. */}
					<p
						className="text-muted-foreground text-xs sm:order-first sm:mr-auto"
						role={tooMany ? "alert" : undefined}
					>
						{itemsLine(items.length, maxItems)}
					</p>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}

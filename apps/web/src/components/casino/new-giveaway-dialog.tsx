"use client";

import type { CasinoItem } from "@hype/contracts/casino";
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
import { useState } from "react";
import { useMe } from "@/hooks/use-me";
import { useKeptDraft } from "@/hooks/use-session-draft";
import { api } from "@/lib/api-client";
import { draftKey } from "@/lib/form-draft";
import { GIVEAWAYS_KEY } from "@/lib/live/query-keys";
import { toast } from "@/lib/toast";

import { formatLength } from "./format";
import { itemsLine } from "./pick-limit";
import { StakePicker, useInvalidateStakeItems } from "./stake-picker";
import type { GiveawayOptions } from "./types";

export function NewGiveawayDialog({
	open,
	onOpenChange,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
}) {
	const router = useRouter();
	const queryClient = useQueryClient();
	const invalidateStakeItems = useInvalidateStakeItems();
	const me = useMe();
	const [title, setTitle] = useState("");
	const [message, setMessage] = useState("");
	const [entries, setEntries] = useState("0");
	const [length, setLength] = useState("3600");
	const [items, setItems] = useState<CasinoItem[]>([]);
	// Not the items: they can be sold or traded by the time the player is back.
	const clearDraft = useKeptDraft(
		draftKey("giveaway-draft", me.data?.user.id),
		{ entries, length, message, title },
		(kept) => {
			setTitle(kept.title);
			setMessage(kept.message);
			setEntries(kept.entries);
			setLength(kept.length);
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
				maxEntries: Number(entries || 0),
				message,
				title,
			}),
		onError: (error) => toast.error(error.message),
		onSuccess: (res) => {
			toast.success(`Giveaway #${res.number} created`);
			setTitle("");
			setMessage("");
			setEntries("0");
			setLength("3600");
			setItems([]);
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
					<DialogDescription>
						Items leave your inventory until a random entrant wins them. If
						nobody enters, they go back to your inventory.
					</DialogDescription>
				</DialogHeader>
				<div className="grid gap-3">
					<div className="space-y-1.5">
						<Label htmlFor="ga-title">Title</Label>
						<Input
							id="ga-title"
							maxLength={options.data?.maxTitle ?? 120}
							onChange={(e) => setTitle(e.target.value)}
							placeholder="I'm rich so I'm sharing it with you guys!"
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
						<div className="space-y-1.5">
							<Label htmlFor="ga-entries">
								Maximum entries (0 for infinite)
							</Label>
							<Input
								id="ga-entries"
								inputMode="numeric"
								onChange={(e) => setEntries(e.target.value.replace(/\D/g, ""))}
								value={entries}
							/>
						</div>
						<div className="space-y-1.5">
							<Label htmlFor="ga-length">Length</Label>
							{/* A bottom drawer on a phone (OptionSelect). */}
							<OptionSelect
								id="ga-length"
								onValueChange={setLength}
								options={(options.data?.lengths ?? [Number(length)]).map(
									(s) => ({ label: formatLength(s), value: String(s) })
								)}
								value={length}
							/>
						</div>
					</div>
					{open ? (
						<StakePicker
							bulk
							maxItems={maxItems}
							onChange={setItems}
							picked={items}
						/>
					) : null}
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

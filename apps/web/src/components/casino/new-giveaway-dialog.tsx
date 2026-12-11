"use client";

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
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@hype/ui/components/select";
import { Textarea } from "@hype/ui/components/textarea";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/api-client";
import { GIVEAWAYS_KEY } from "@/lib/live/query-keys";
import { toast } from "@/lib/toast";

import { formatLength } from "./format";
import { StakeItemPicker, useInvalidateStakeItems } from "./stake-item-picker";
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
	const [title, setTitle] = useState("");
	const [message, setMessage] = useState("");
	const [entries, setEntries] = useState("0");
	const [length, setLength] = useState("3600");
	const [items, setItems] = useState<string[]>([]);
	const options = useQuery({
		enabled: open,
		queryFn: () => api.get<GiveawayOptions>("/api/casino/giveaways/options"),
		queryKey: [...GIVEAWAYS_KEY, "options"],
		staleTime: Number.POSITIVE_INFINITY,
	});
	const create = useMutation({
		mutationFn: () =>
			api.post<{ id: string; number: number }>("/api/casino/giveaways", {
				itemIds: items,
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
			setItems([]);
			onOpenChange(false);
			queryClient.invalidateQueries({ queryKey: GIVEAWAYS_KEY });
			invalidateStakeItems();
			router.push(`/arcade/giveaways/${res.id}` as Route);
		},
	});
	const maxEntries = options.data?.maxEntries ?? 99_999_999;
	const entriesValue = Number(entries || 0);
	const valid =
		title.trim().length > 0 &&
		items.length > 0 &&
		Number.isInteger(entriesValue) &&
		entriesValue >= 0 &&
		entriesValue <= maxEntries;
	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent className="sm:max-w-2xl">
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
								onChange={(e) => setEntries(e.target.value.replace(/\D/gu, ""))}
								value={entries}
							/>
						</div>
						<div className="space-y-1.5">
							{/* biome-ignore lint/a11y/noLabelWithoutControl: caption for the Select below; its trigger button carries aria-label="Length" */}
							<Label>Length</Label>
							<Select
								onValueChange={(v) => setLength(String(v))}
								value={length}
							>
								<SelectTrigger aria-label="Length" className="w-full">
									<SelectValue>{formatLength(Number(length))}</SelectValue>
								</SelectTrigger>
								<SelectContent>
									{(options.data?.lengths ?? [Number(length)]).map((s) => (
										<SelectItem key={s} value={String(s)}>
											{formatLength(s)}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
						</div>
					</div>
					{open ? (
						<StakeItemPicker
							from="casino"
							onChange={setItems}
							selected={items}
						/>
					) : null}
				</div>
				<DialogFooter>
					<Button
						disabled={!valid || create.isPending}
						onClick={() => create.mutate()}
					>
						Create
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}

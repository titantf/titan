"use client";

import { plainText } from "@hype/contracts/colour-codes";
import { Alert, AlertDescription, AlertTitle } from "@hype/ui/components/alert";
import { Button } from "@hype/ui/components/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import { Input } from "@hype/ui/components/input";
import { Label } from "@hype/ui/components/label";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ShieldAlertIcon } from "lucide-react";
import type { FormEvent } from "react";
import { useState } from "react";
import { ConfirmDialog } from "@/components/core/confirm-button";
import { ColouredText } from "@/components/name-tags/coloured-text";
import { api } from "@/lib/api-client";
import { toast } from "@/lib/toast";

import { qualityColor } from "./constants";
import { toastError, useAttemptKey, useDebounced } from "./hooks";
import { ItemTile } from "./item-tile";
import type { ItemDef } from "./types";

/** titanium.php — Titanium Distributor (staff). */
export function TitaniumForm({
	me,
}: {
	me: { name: string; steamId: string };
}) {
	const [steamId, setSteamId] = useState("");
	// Recipient resolved from the typed Steam ID, waiting for confirmation.
	const [confirmFor, setConfirmFor] = useState<{
		name: string;
		steamId: string;
	} | null>(null);
	const [search, setSearch] = useState("");
	const [item, setItem] = useState<ItemDef | null>(null);
	const q = useDebounced(search.trim(), 300);

	const results = useQuery({
		enabled: q.length >= 3,
		queryFn: () =>
			api.get<{ items: ItemDef[] }>("/api/inventory/admin/catalog", { q }),
		queryKey: ["inventory", "admin-catalog", q],
	});

	// Retrying the same grant (e.g. after a timeout) reuses its key, so the
	// server replays it instead of granting a second copy.
	const attempt = useAttemptKey();
	const grant = useMutation({
		mutationFn: () =>
			api.post<{ item: ItemDef; recipient: { name: string } }>(
				"/api/inventory/admin/titanium",
				{ itemId: item?.itemId, steamId: steamId.trim() },
				{ idempotencyKey: attempt.current() }
			),
		onError: toastError,
		onSuccess: (res) => {
			attempt.reset();
			toast.success(
				`Granted ${res.recipient.name} a Titanium ${plainText(res.item.name)}.`
			);
			setItem(null);
		},
	});

	async function submit(event: FormEvent) {
		event.preventDefault();
		if (!(steamId.trim() && item)) {
			toast.error("Enter a Steam ID and pick an item.");
			return;
		}
		try {
			const who = await api.get<{ name: string; steamId: string }>(
				"/api/commerce/admin/players/resolve",
				{ steamId: steamId.trim() }
			);
			if (who.steamId === me.steamId) {
				toast.error(
					"You cannot grant Titanium items to yourself; ask another admin."
				);
				return;
			}
			setConfirmFor(who);
		} catch (error) {
			toastError(error);
		}
	}

	const groups = new Map<string, ItemDef[]>();
	for (const row of results.data?.items ?? []) {
		const key = row.type.includes("Name Tag") ? "Name Tags" : row.type;
		groups.set(key, [...(groups.get(key) ?? []), row]);
	}

	return (
		<div className="space-y-4">
			<Alert variant="destructive">
				<ShieldAlertIcon />
				<AlertTitle>Staff only</AlertTitle>
				<AlertDescription>
					Abuse of this feature is strictly not tolerated. Every grant is logged
					and the player is notified.
				</AlertDescription>
			</Alert>
			<Card>
				<CardHeader>
					<CardTitle>Grant a Titanium item</CardTitle>
					<CardDescription>
						Creates the Titanium variant of the chosen item if needed and adds
						it to the player's inventory.
					</CardDescription>
				</CardHeader>
				<CardContent>
					<form className="space-y-4" onSubmit={submit}>
						<div className="space-y-2">
							<Label htmlFor="titanium-steamid">Steam ID (any format)</Label>
							<div className="flex gap-2">
								<Input
									id="titanium-steamid"
									onChange={(e) => {
										attempt.reset();
										setSteamId(e.target.value);
									}}
									placeholder="STEAM_0:1:123, [U:1:246] or 7656119…"
									value={steamId}
								/>
							</div>
						</div>
						<div className="space-y-2">
							<Label htmlFor="titanium-item">Item</Label>
							<Input
								id="titanium-item"
								onChange={(e) => setSearch(e.target.value)}
								placeholder="Search items (min. 3 characters)"
								value={search}
							/>
							{item ? (
								<p className="text-sm">
									Selected:{" "}
									<span style={{ color: qualityColor("Titanium") }}>
										Titanium <ColouredText text={item.name} />
									</span>{" "}
									<span className="text-muted-foreground">
										(base: {item.quality})
									</span>
								</p>
							) : null}
							<div className="max-h-80 space-y-3 overflow-y-auto">
								{[...groups.entries()].map(([group, rows]) => (
									<div key={group}>
										<p className="text-muted-foreground mb-1 text-xs uppercase">
											{group}
										</p>
										<div className="flex flex-wrap gap-2">
											{rows.map((row) => (
												<ItemTile
													item={row}
													key={row.itemId}
													onClick={() => {
														attempt.reset();
														setItem(row);
													}}
													selected={item?.itemId === row.itemId}
													size="sm"
												/>
											))}
										</div>
									</div>
								))}
								{results.isSuccess && groups.size === 0 ? (
									<p className="text-muted-foreground text-sm">
										No items found.
									</p>
								) : null}
							</div>
						</div>
						<Button disabled={grant.isPending} type="submit">
							Grant
						</Button>
					</form>
				</CardContent>
			</Card>
			<ConfirmDialog
				confirmLabel="Grant"
				description="The grant is logged, posted to the staff channel and the player is notified."
				onConfirm={() => grant.mutate()}
				onOpenChange={(open) => {
					if (!open) {
						setConfirmFor(null);
					}
				}}
				open={confirmFor !== null}
				title={
					confirmFor && item
						? `Grant a Titanium ${plainText(item.name)} to ${confirmFor.name || confirmFor.steamId}?`
						: "Grant Titanium item?"
				}
			/>
		</div>
	);
}

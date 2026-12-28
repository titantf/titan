"use client";

import { plainText, shownName } from "@hype/contracts/colour-codes";
import { Alert, AlertDescription, AlertTitle } from "@hype/ui/components/alert";
import { Button } from "@hype/ui/components/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import { useMutation } from "@tanstack/react-query";
import { ShieldAlertIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { staffPlayerHref } from "@/components/admin/kit/person";
import {
	type PickedPlayer,
	PlayerField,
	PlayerSummary,
} from "@/components/admin/pickers/player-field";
import { ConfirmDialog } from "@/components/core/confirm-button";
import { CatalogPick, fromDef } from "@/components/items/picker/catalog-pick";
import { ColouredText } from "@/components/name-tags/coloured-text";
import { api } from "@/lib/api-client";
import { useAttemptKey } from "@/lib/attempt-keys";
import { qualityTextColor } from "@/lib/name-color";
import { toast } from "@/lib/toast";

import { toastError } from "./hooks";
import type { ItemDef } from "./types";

async function searchCatalog(q: string) {
	const res = await api.get<{ items: ItemDef[] }>(
		"/api/inventory/admin/catalog",
		{ q }
	);
	return res.items;
}

/** titanium.php — Titanium Distributor (staff). */
export function TitaniumForm({
	me,
}: {
	me: { name: string; steamId: string };
}) {
	const router = useRouter();
	const [player, setPlayer] = useState<PickedPlayer | null>(null);
	const [confirming, setConfirming] = useState(false);
	const [item, setItem] = useState<ItemDef | null>(null);

	// Retrying the same grant (e.g. after a timeout) reuses its key, so the
	// server replays it instead of granting a second copy.
	const attempt = useAttemptKey();
	const body = { itemId: item?.itemId, steamId: player?.steamId };
	const grant = useMutation({
		mutationFn: () =>
			api.post<{ item: ItemDef; recipient: { name: string } }>(
				"/api/inventory/admin/titanium",
				body,
				{ idempotencyKey: attempt.keyFor(body) }
			),
		onError: (error) => {
			// Refused: the next press is a new grant, also for another player.
			attempt.settle(error);
			toastError(error);
		},
		onSuccess: (res) => {
			attempt.reset();
			const to = player;
			toast.success(
				`Granted ${res.recipient.name} a Titanium ${plainText(res.item.name)}.`,
				to
					? {
							action: {
								label: "Open player",
								onClick: () => router.push(staffPlayerHref(to.id)),
							},
						}
					: undefined
			);
			setItem(null);
		},
	});

	function submit(event: FormEvent) {
		event.preventDefault();
		if (!(player && item)) {
			toast.error("Choose a player and pick an item.");
			return;
		}
		if (player.steamId === me.steamId) {
			toast.error(
				"You cannot grant Titanium items to yourself; ask another admin."
			);
			return;
		}
		setConfirming(true);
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
						<PlayerField
							onChange={(next) => {
								attempt.reset();
								setPlayer(next);
							}}
							value={player}
						/>
						<CatalogPick
							description="Search the catalogue by name. The player gets its Titanium variant."
							id="titanium-item"
							label="Item"
							minSearch={3}
							onPick={(row) => {
								attempt.reset();
								setItem(row);
							}}
							queryKey={(q) => ["inventory", "admin-catalog", q]}
							search={searchCatalog}
							summary={
								item ? (
									<span className="text-sm">
										<span style={{ color: qualityTextColor("Titanium") }}>
											Titanium <ColouredText text={shownName(item)} />
										</span>{" "}
										<span className="text-muted-foreground">
											(base: {item.quality})
										</span>
									</span>
								) : null
							}
							title="Item to grant as Titanium"
							toItem={fromDef}
							value={item}
						/>
						<Button busy={grant.isPending} type="submit">
							Grant
						</Button>
					</form>
				</CardContent>
			</Card>
			<ConfirmDialog
				body={player ? <PlayerSummary player={player} /> : null}
				confirmLabel="Grant"
				description="The grant is logged, posted to the staff channel and the player is notified."
				onConfirm={() => grant.mutate()}
				onOpenChange={setConfirming}
				open={confirming && player !== null && item !== null}
				title={
					player && item
						? `Grant a Titanium ${plainText(item.name)} to ${player.name || player.steamId}?`
						: "Grant Titanium item?"
				}
			/>
		</div>
	);
}

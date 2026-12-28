"use client";

import type {
	ChemistryGrantResult,
	ChemistryTarget,
} from "@hype/contracts/chemistry";
import {
	CHEMISTRY_RARITIES,
	type ChemistryRarity,
} from "@hype/contracts/chemistry-rules";
import { plainText } from "@hype/contracts/colour-codes";
import { Button } from "@hype/ui/components/button";
import { Label } from "@hype/ui/components/label";
import { Textarea } from "@hype/ui/components/textarea";
import { useMutation } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import {
	type PickedPlayer,
	PlayerField,
} from "@/components/admin/pickers/player-field";
import { ConfirmDialog } from "@/components/core/confirm-button";
import { toastError } from "@/components/inventory/hooks";
import { CatalogPick, fromDef } from "@/components/items/picker/catalog-pick";
import { ColouredText } from "@/components/name-tags/coloured-text";
import { api } from "@/lib/api-client";
import { useAttemptKey } from "@/lib/attempt-keys";
import { qualityTextColor } from "@/lib/name-color";
import { toast } from "@/lib/toast";

const toItem = (t: ChemistryTarget) => fromDef(t.item);

async function searchTargets(q: string) {
	const res = await api.get<{ items: ChemistryTarget[] }>(
		"/api/chemistry/targets",
		{ q }
	);
	return res.items;
}

/** Root: grant a player an unopened Chemistry Set, with a reason. */
export function AdminGrant({ me }: { me: { steamId: string } }) {
	const [player, setPlayer] = useState<PickedPlayer | null>(null);
	const [reason, setReason] = useState("");
	const [rarity, setRarity] = useState<ChemistryRarity>("Holy");
	const [target, setTarget] = useState<ChemistryTarget | null>(null);
	const [confirming, setConfirming] = useState(false);
	const attempt = useAttemptKey();
	const body = {
		rarity,
		reason: reason.trim(),
		steamId: player?.steamId,
		targetItemId: target?.item.itemId,
	};
	const grant = useMutation({
		mutationFn: () =>
			api.post<ChemistryGrantResult>("/api/chemistry/admin/grants", body, {
				idempotencyKey: attempt.keyFor(body),
			}),
		onError: (error) => {
			// Refused: the next press is a new grant, also for another player.
			attempt.settle(error);
			toastError(error);
		},
		onSuccess: (res) => {
			attempt.reset();
			toast.success(`Granted ${res.recipient.name} a ${res.set.name}.`);
			setTarget(null);
			setReason("");
		},
	});

	function submit(event: FormEvent) {
		event.preventDefault();
		if (!(player && target && reason.trim().length >= 3)) {
			toast.error("Choose a player, pick an item and give a reason.");
			return;
		}
		if (player.steamId === me.steamId) {
			toast.error("You cannot grant Chemistry Sets to yourself.");
			return;
		}
		setConfirming(true);
	}

	return (
		<form className="space-y-4" onSubmit={submit}>
			<PlayerField
				balances={false}
				onChange={(next) => {
					attempt.reset();
					setPlayer(next);
				}}
				value={player}
			/>
			<fieldset className="space-y-2">
				<legend className="font-medium text-sm">Rarity</legend>
				<div className="flex flex-wrap gap-2">
					{CHEMISTRY_RARITIES.map((r) => (
						<Button
							key={r}
							onClick={() => {
								attempt.reset();
								setRarity(r);
							}}
							size="sm"
							type="button"
							variant={r === rarity ? "default" : "outline"}
						>
							<span
								style={{
									color: r === rarity ? undefined : qualityTextColor(r),
								}}
							>
								{r}
							</span>
						</Button>
					))}
				</div>
			</fieldset>
			<CatalogPick
				description="Search by name for the item the set turns copies into."
				id="chem-grant-item"
				label="Item the set names"
				minSearch={2}
				onPick={(t) => {
					attempt.reset();
					setTarget(t);
				}}
				queryKey={(q) => ["chemistry", "admin-targets", q]}
				search={searchTargets}
				summary={
					target ? (
						<span
							className="text-sm"
							style={{ color: qualityTextColor(rarity) }}
						>
							{rarity} Chemistry Set: <ColouredText text={target.item.name} />
						</span>
					) : null
				}
				title="Item the set names"
				toItem={toItem}
				value={target}
			/>
			<div className="space-y-2">
				<Label htmlFor="chem-grant-reason">Reason (logged)</Label>
				<Textarea
					id="chem-grant-reason"
					maxLength={500}
					onChange={(e) => setReason(e.target.value)}
					value={reason}
				/>
			</div>
			<Button busy={grant.isPending} type="submit">
				Grant
			</Button>
			<ConfirmDialog
				confirmLabel="Grant"
				description="The grant is logged with your reason, posted to the staff channel and the player is notified."
				onConfirm={() => grant.mutate()}
				onOpenChange={setConfirming}
				open={confirming}
				title={
					player && target
						? `Grant a ${rarity} Chemistry Set: ${plainText(target.item.name)} to ${player.name || player.steamId}?`
						: "Grant a Chemistry Set?"
				}
			/>
		</form>
	);
}

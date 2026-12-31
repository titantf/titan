"use client";

import { IP_BAN_LIMITS } from "@hype/contracts/ip-bans";
import { Button } from "@hype/ui/components/button";
import { Field, FieldDescription, FieldLabel } from "@hype/ui/components/field";
import { Input } from "@hype/ui/components/input";
import { Textarea } from "@hype/ui/components/textarea";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { type FormEvent, useId, useState } from "react";

import { FilterChips } from "@/components/admin/kit/controls";
import { staffPlayerHref } from "@/components/admin/kit/person";
import { Panel, PanelTitle } from "@/components/admin/kit/surface";
import {
	type PickedPlayer,
	PlayerField,
	PlayerSummary,
} from "@/components/admin/pickers/player-field";
import { SimpleSelect } from "@/components/admin/simple-select";
import { toastError } from "@/components/commerce/use-api-error";
import { ConfirmDialog } from "@/components/core/confirm-button";
import { api } from "@/lib/api-client";
import { useAttemptKey } from "@/lib/attempt-keys";
import { toast } from "@/lib/toast";

import { IP_BANS_KEY } from "./ip-ban-list";

type Mode = "ip" | "player";

const MODES = [
	{ label: "Player and address", value: "player" },
	{ label: "Address only", value: "ip" },
] as const;

const LENGTHS = [
	{ label: "1 day", value: "1" },
	{ label: "3 days", value: "3" },
	{ label: "7 days", value: "7" },
	{ label: "30 days", value: "30" },
	{ label: "90 days", value: "90" },
	{ label: "1 year", value: "365" },
] as const;
const PERMANENT = { label: "Permanent", value: "0" } as const;

/**
 * Bans a player's account with the address of their last join, or (admins)
 * an address alone.
 */
export function IpBanForm({ isAdmin }: { isAdmin: boolean }) {
	const id = useId();
	const router = useRouter();
	const queryClient = useQueryClient();
	const attempt = useAttemptKey();
	const [mode, setMode] = useState<Mode>("player");
	const [address, setAddress] = useState("");
	const [player, setPlayer] = useState<PickedPlayer | null>(null);
	const [days, setDays] = useState("7");
	const [reason, setReason] = useState("");
	const [confirming, setConfirming] = useState(false);
	const byPlayer = mode === "player";
	const ban = useMutation({
		mutationFn: (body: Record<string, number | string>) =>
			api.post(`/api/admin/ip-bans${byPlayer ? "/player" : ""}`, body, {
				idempotencyKey: attempt.keyFor(body),
			}),
		onError: (error) => {
			attempt.settle(error);
			toastError(error);
		},
		onSuccess: () => {
			attempt.reset();
			const banned = byPlayer ? player : null;
			setAddress("");
			setPlayer(null);
			setReason("");
			queryClient.invalidateQueries({ queryKey: IP_BANS_KEY });
			toast.success(
				"Banned. Game servers get the address within 5 minutes.",
				banned
					? {
							action: {
								label: "Open player",
								onClick: () => router.push(staffPlayerHref(banned.id)),
							},
						}
					: undefined
			);
		},
	});
	const changeMode = (next: Mode) => {
		setMode(next);
		setAddress("");
		setPlayer(null);
		if (next === "ip" && days === PERMANENT.value) {
			setDays("7");
		}
	};
	const target = byPlayer ? (player?.steamId ?? "") : address.trim();
	const why = reason.trim();
	const lengthLabel =
		[...LENGTHS, PERMANENT].find((l) => l.value === days)?.label ?? "";
	const submit = (e: FormEvent) => {
		e.preventDefault();
		if (target) {
			setConfirming(true);
		}
	};
	const confirm = () =>
		ban.mutate({
			[byPlayer ? "steamId" : "ip"]: target,
			expiresInDays: Number(days),
			reason: why,
		});
	return (
		<Panel>
			<PanelTitle
				hint="Everyone behind the same router or mobile network shares an address, so keep IP bans short."
				title="New IP ban"
			/>
			<form className="mt-4 grid gap-4" onSubmit={submit}>
				{isAdmin ? (
					<FilterChips
						label="What to ban"
						onChange={changeMode}
						options={MODES}
						value={mode}
					/>
				) : null}
				<div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_12rem]">
					{byPlayer ? (
						<Field>
							<PlayerField
								balances={false}
								onChange={setPlayer}
								value={player}
							/>
							<FieldDescription>
								Bans the account and the address of their last join in the past
								24 hours. The address ban ends with the account ban, or after a
								year at most.
							</FieldDescription>
						</Field>
					) : (
						<Field>
							<FieldLabel htmlFor={`${id}-who`}>IP address</FieldLabel>
							<Input
								autoComplete="off"
								id={`${id}-who`}
								maxLength={64}
								onChange={(e) => setAddress(e.target.value)}
								required
								value={address}
							/>
							<FieldDescription>
								No account is banned. The ban ends after a year at most.
							</FieldDescription>
						</Field>
					)}
					<Field>
						<FieldLabel htmlFor={`${id}-days`}>Length</FieldLabel>
						<SimpleSelect
							// As tall as the player button beside it.
							className={byPlayer ? "data-[size=default]:h-10" : undefined}
							id={`${id}-days`}
							onChange={setDays}
							options={byPlayer ? [...LENGTHS, PERMANENT] : LENGTHS}
							value={days}
						/>
					</Field>
				</div>
				<Field>
					<FieldLabel htmlFor={`${id}-reason`}>Reason</FieldLabel>
					<Textarea
						id={`${id}-reason`}
						maxLength={500}
						minLength={IP_BAN_LIMITS.minReason}
						onChange={(e) => setReason(e.target.value)}
						required
						value={reason}
					/>
					<FieldDescription>
						{byPlayer
							? "The player reads this when they try to join. Leave the address out."
							: "Stored in the staff log. Leave the address out."}
					</FieldDescription>
				</Field>
				<div className="flex justify-end">
					<Button
						busy={ban.isPending}
						className="pointer-coarse:h-11 max-sm:h-11"
						disabled={!target || why.length < IP_BAN_LIMITS.minReason}
						type="submit"
						variant="destructive"
					>
						{byPlayer ? "Ban player and address" : "Ban address"}
					</Button>
				</div>
			</form>
			<ConfirmDialog
				body={
					byPlayer && player ? (
						<PlayerSummary balances={false} player={player} />
					) : null
				}
				confirmLabel={byPlayer ? "Ban player and address" : "Ban address"}
				description={`${lengthLabel === PERMANENT.label ? "Permanent" : `For ${lengthLabel}`}. Reason: ${why}`}
				destructive
				onConfirm={confirm}
				onOpenChange={setConfirming}
				open={confirming && target !== ""}
				title={
					byPlayer
						? `Ban ${player?.name || player?.steamId || "this player"} and their address?`
						: `Ban the address ${target}?`
				}
			/>
		</Panel>
	);
}

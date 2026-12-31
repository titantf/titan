"use client";

/**
 * Friends and the daily check-in, on the same menu as the Seed Shop.
 * Presentational only: rows and rewards come in as props.
 */

import { Button } from "@hype/ui/components/button";
import type { ReactNode } from "react";
import { Num } from "@/components/core/num";
import { FruitArt, TowerArt } from "./farm-art-items";
import { Tf2ItemArt } from "./farm-art-tf2";
import { checkInSeedText } from "./farm-rows";
import { FarmSheet, type FarmSheetProps, SeedPacket } from "./farm-sheets";

export interface FarmFriendRow {
	/** The crop a watering goes to first, or null when nothing grows. */
	crop: { id: string; name: string } | null;
	/** How many crops grow on their farm. */
	growing: number;
	id: string;
	/** Set while the friendship is too new to water: the button says when it opens. */
	lockedLabel?: string;
	/** Plain name, used in button labels for screen readers. */
	name: string;
	/** That crop's stage in words, for example "Fruit". */
	stageName?: string;
	/** True once you watered their crops today. */
	watered: boolean;
	/** True when they watered your crops today. */
	wateredYou?: boolean;
	/** How the row shows the player: the site's UserChip, or a plain name. */
	who?: ReactNode;
}

function friendAction(friend: FarmFriendRow, busy: boolean): string {
	if (!friend.crop) {
		return "Nothing planted";
	}
	if (friend.watered) {
		return "Watered today";
	}
	if (friend.lockedLabel) {
		return friend.lockedLabel;
	}
	return busy ? "Watering" : "Water";
}

/** What grows on a friend's farm, in one line. */
function growingText({ crop, growing, stageName }: FarmFriendRow): string {
	if (!crop) {
		return "Nothing growing";
	}
	const others = growing - 1;
	return [crop.name, stageName, others > 0 ? `${others} more growing` : ""]
		.filter(Boolean)
		.join(", ");
}

/** Friends: water each friend's crops once a day; they can water yours. */
export function FarmFriendsSheet({
	open,
	onOpenChange,
	failed = false,
	friends,
	loading = false,
	note,
	pendingId = null,
	onRetry,
	onWater,
}: FarmSheetProps & {
	/** True when the list could not be read: nothing is known of the friends. */
	failed?: boolean;
	friends: readonly FarmFriendRow[];
	/** True while the list is on its way: no empty message yet. */
	loading?: boolean;
	/** A line under the list, for example when the day starts again. */
	note?: string;
	pendingId?: string | null;
	onRetry?: () => void;
	onWater: (id: string) => void;
}) {
	return (
		<FarmSheet
			footer={note ? <span className="tf-sheet-soft">{note}</span> : undefined}
			lead="Water a friend's crops once a day. Your friends can do the same for yours."
			onOpenChange={onOpenChange}
			open={open}
			title="Friends"
		>
			{loading ? (
				<p className="tf-sheet-soft px-5 py-8 text-center text-sm">
					Loading your friends.
				</p>
			) : null}
			{failed && !loading ? (
				<div
					className="flex flex-col items-center gap-3 px-5 py-8 text-center text-sm"
					role="alert"
				>
					<p className="tf-sheet-soft">Your friends could not be loaded.</p>
					<Button className="tf-sheet-button" onClick={onRetry} size="sm">
						Try again
					</Button>
				</div>
			) : null}
			{!(failed || loading) && friends.length === 0 ? (
				<p className="tf-sheet-soft px-5 py-8 text-center text-sm">
					No friends on the farm yet. Add friends from their profile, then water
					each other's crops once a day.
				</p>
			) : null}
			{!loading && friends.length > 0 ? (
				<ul>
					{friends.map((friend) => (
						<li
							className="tf-sheet-shelf flex items-center gap-3 px-4 py-3"
							key={friend.id}
						>
							<span className="tf-sheet-slot size-12 shrink-0 p-1.5">
								{friend.crop ? (
									<FruitArt className="size-full" id={friend.crop.id} />
								) : (
									<Tf2ItemArt className="size-full" item="seeds" />
								)}
							</span>
							<div className="min-w-0 flex-1 space-y-0.5">
								<p className="truncate font-semibold text-sm">
									{friend.who ?? friend.name}
								</p>
								<p className="tf-sheet-soft truncate text-xs">
									{growingText(friend)}
								</p>
								{friend.wateredYou ? (
									<p className="tf-sheet-owned text-[11px]">
										Watered your crops today
									</p>
								) : null}
							</div>
							<Button
								aria-label={
									friend.crop && !friend.watered && !friend.lockedLabel
										? `Water ${friend.name}'s crops`
										: undefined
								}
								busy={pendingId !== null}
								className="tf-sheet-button shrink-0"
								disabled={
									!friend.crop || friend.watered || Boolean(friend.lockedLabel)
								}
								onClick={() => onWater(friend.id)}
								size="sm"
							>
								{friendAction(friend, pendingId === friend.id)}
							</Button>
						</li>
					))}
				</ul>
			) : null}
		</FarmSheet>
	);
}

/** The daily check-in: bonus drips and seeds of one crop, once a day. */
export function FarmDailySheet({
	open,
	onOpenChange,
	drips,
	seeds,
	seed,
	checkedIn,
	note,
	pending = false,
	onCheckIn,
}: FarmSheetProps & {
	/** Bonus drips today's check-in gives. */
	drips: number;
	/** Seeds today's check-in gives. */
	seeds: number;
	/** The seed today's check-in gave, or null before it is rolled. */
	seed: { id: string; name: string } | null;
	checkedIn: boolean;
	/** A line under the reward, for example when the next check-in opens. */
	note?: string;
	pending?: boolean;
	onCheckIn: () => void;
}) {
	const words = checkInSeedText(seeds);
	const seedCount = (
		<p className="font-display font-extrabold text-base uppercase leading-none">
			{words.count}
		</p>
	);
	return (
		<FarmSheet
			footer={note ? <span className="tf-sheet-soft">{note}</span> : undefined}
			lead={words.lead}
			onOpenChange={onOpenChange}
			open={open}
			title="Daily check-in"
		>
			<div className="grid grid-cols-2">
				<div className="tf-sheet-shelf flex flex-col items-center gap-2 p-5 text-center">
					<TowerArt className="h-20 w-auto" />
					<p className="font-display font-extrabold text-2xl tabular-nums leading-none">
						+<Num value={drips} />
					</p>
					<p className="tf-sheet-soft text-xs">bonus drips in the tank</p>
				</div>
				<div className="tf-sheet-shelf flex flex-col items-center gap-2 p-5 text-center">
					{seed ? (
						<>
							<SeedPacket className="w-20 p-1" cropId={seed.id} />
							{seedCount}
							<p className="tf-sheet-soft text-xs">{seed.name}</p>
						</>
					) : (
						<>
							<Tf2ItemArt className="h-20 w-auto" item="seeds" />
							{seedCount}
							<p className="tf-sheet-soft text-xs">
								{checkedIn ? "in your seed bag" : "picked at random"}
							</p>
						</>
					)}
				</div>
			</div>
			<div className="px-5 pt-1 pb-5">
				<Button
					busy={pending}
					className="tf-sheet-button h-10 w-full text-base"
					disabled={checkedIn}
					onClick={onCheckIn}
				>
					{checkedIn ? "Checked in today" : "Check in"}
				</Button>
			</div>
		</FarmSheet>
	);
}

"use client";

import type { Route } from "next";
import Link from "next/link";
import { CurrencyIcon } from "@/components/core/currency-icon";
import { ItemImg, itemFrame, QualityTag } from "@/components/items/item-image";
import { ColouredText } from "@/components/name-tags/coloured-text";
import { formatNumber } from "@/lib/format";

import type { Reward } from "./types";

const ICON_BOX = "flex size-11 shrink-0 items-center justify-center";

function Row({
	icon,
	title,
	where,
}: {
	icon: React.ReactNode;
	title: React.ReactNode;
	where: React.ReactNode;
}) {
	return (
		<li className="flex items-center gap-3 px-4 py-2.5">
			{icon}
			<div className="min-w-0 flex-1 font-semibold text-[15px] tabular-nums">
				{title}
			</div>
			<div className="text-right text-muted-foreground text-xs tabular-nums">
				{where}
			</div>
		</li>
	);
}

/**
 * A payout, one row per reward: what it is and where it went. `balances` are
 * the totals after the payout; leave them out for a reward that is only
 * promised (the weekly bonus on the week card).
 */
export function RewardRows({
	rewards,
	balances,
}: {
	rewards: readonly Reward[];
	balances?: { gems: number; xp: number };
}) {
	return (
		<ul className="divide-y divide-border">
			{rewards.map((reward) => {
				if (reward.kind === "item") {
					return (
						<Row
							icon={
								<span
									className={`item-frame ${ICON_BOX} p-1`}
									{...itemFrame(reward.item.quality)}
								>
									<ItemImg
										alt=""
										image={reward.item.image}
										// No itemId: the routes have not landed, so `id` is
										// not known to be a catalog id yet.
										preview={{
											image: reward.item.image,
											name: reward.item.name,
											quality: reward.item.quality,
											type: reward.item.type,
										}}
										quality={reward.item.quality}
										size={44}
									/>
								</span>
							}
							key={reward.item.id}
							title={
								<>
									<ColouredText text={reward.item.name} />
									<QualityTag className="flex" quality={reward.item.quality} />
								</>
							}
							where={
								balances ? (
									<Link
										className="font-semibold text-brand-text hover:underline"
										href={"/inventory" as Route}
									>
										In your inventory
									</Link>
								) : (
									"Goes to your inventory"
								)
							}
						/>
					);
				}
				const gems = reward.kind === "gems";
				const total = gems ? balances?.gems : balances?.xp;
				return (
					<Row
						icon={
							<span className={ICON_BOX}>
								<CurrencyIcon
									className="size-8 scale-100"
									currency={gems ? "gems" : "xp"}
								/>
							</span>
						}
						key={reward.kind}
						title={`+${formatNumber(reward.amount)} ${gems ? "gems" : "XP"}`}
						where={
							total === undefined
								? null
								: `You now have ${formatNumber(total)} ${gems ? "gems" : "XP"}`
						}
					/>
				);
			})}
		</ul>
	);
}

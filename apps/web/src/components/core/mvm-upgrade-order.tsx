"use client";

import {
	groupFirst,
	groupsOf,
	MVM_CLASSES,
	MVM_UPGRADE_GROUPS,
	MVM_UPGRADE_PICKS,
	type MvmUpgradeOrder as Order,
	readUpgradeOrder,
	togglePick,
	upgradesOf,
	writeUpgradeOrder,
} from "@hype/contracts/mvm-upgrade-order";
import { Button } from "@hype/ui/components/button";
import { type ReactNode, useState } from "react";

import { OptionSelect, SettingRow } from "./setting-controls";

const NO_ORDER: Order = { groups: [], picks: [] };

const isOwn = ({ groups, picks }: Order) =>
	groups.length > 0 || picks.length > 0;

/** What the numbers below mean for the order the class has now. */
function hintOf(order: Order): string {
	if (order.groups.length > 0) {
		return "Bought from the top. In each group, the numbers come first.";
	}
	return order.picks.length > 0
		? "The numbers are bought first, then the rest in Titan's order."
		: "Titan's order. Press an upgrade to buy it first, or put a whole group first.";
}

/**
 * The player's own order of MvM auto-upgrade, per class: which of weapons,
 * body and canteen comes first, and the single upgrades that do. In game it is
 * !upgradeorder. Each press is saved.
 */
export function MvmUpgradeOrder({
	description,
	disabled,
	id,
	label,
	onChange,
	value,
}: {
	description?: ReactNode;
	disabled: boolean;
	id: string;
	label: string;
	onChange: (value: string) => void;
	value: string;
}) {
	const [classId, setClassId] = useState(MVM_CLASSES[0]?.id ?? 1);
	const order = readUpgradeOrder(value, classId);
	const upgrades = upgradesOf(classId);
	const full = order.picks.length >= MVM_UPGRADE_PICKS;
	const save = (next: Order) =>
		onChange(writeUpgradeOrder(value, classId, next));
	return (
		<div className="pb-3">
			<SettingRow description={description} id={id} label={label}>
				<OptionSelect
					aria-label={`${label}: class`}
					onChange={(next) => setClassId(Number(next))}
					options={MVM_CLASSES.map((entry) => ({
						label: isOwn(readUpgradeOrder(value, entry.id))
							? `${entry.label} (your order)`
							: entry.label,
						value: entry.id,
					}))}
					value={classId}
				/>
			</SettingRow>
			<div className="space-y-3">
				<div className="flex items-center justify-between gap-3">
					<p className="text-muted-foreground text-xs" role="status">
						{full
							? `All ${MVM_UPGRADE_PICKS} picks are used. Press a number to take it back.`
							: hintOf(order)}
					</p>
					<Button
						disabled={disabled || !isOwn(order)}
						onClick={() => save(NO_ORDER)}
						size="xs"
						variant="ghost"
					>
						Titan's order
					</Button>
				</div>
				{groupsOf(order).map((group, place) => {
					const title = MVM_UPGRADE_GROUPS.find(
						({ id: groupId }) => groupId === group
					)?.label;
					const first = place === 0 && order.groups.length > 0;
					return (
						<fieldset className="space-y-1.5" key={group}>
							<legend className="sr-only">{title}</legend>
							<div className="flex items-center gap-2">
								<span aria-hidden="true" className="font-medium text-xs">
									{order.groups.length > 0 ? `${place + 1}. ` : ""}
									{title}
								</span>
								<Button
									aria-label={`Buy ${title} first`}
									aria-pressed={first}
									disabled={disabled || first}
									onClick={() => save(groupFirst(order, group))}
									size="xs"
									variant="ghost"
								>
									{first ? "First" : "Put first"}
								</Button>
							</div>
							<div className="flex flex-wrap gap-1.5">
								{upgrades
									.filter((upgrade) => upgrade.group === group)
									.map((upgrade) => {
										const pick = order.picks.indexOf(upgrade.id);
										const picked = pick !== -1;
										return (
											<Button
												aria-pressed={picked}
												disabled={disabled || (full && !picked)}
												key={upgrade.id}
												onClick={() => save(togglePick(order, upgrade.id))}
												size="xs"
												variant={picked ? "default" : "outline"}
											>
												{picked ? `${pick + 1}. ` : ""}
												{upgrade.label}
											</Button>
										);
									})}
							</div>
						</fieldset>
					);
				})}
			</div>
		</div>
	);
}

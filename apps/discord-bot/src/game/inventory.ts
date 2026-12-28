// /inventory and /wallet: the asker's own items and balances. Always a private
// reply: nobody else in the channel sees what someone owns.
import type { InventoryView, WalletView } from "../backend-world";
import type { PanelBlock } from "../cards/panel";
import type { Command, CommandContext } from "../context";
import { invoker, notice } from "../interaction";
import { credits, num } from "../text";
import { panelReply } from "./panel-reply";

type Items = Extract<InventoryView, { status: "ok" }>;
type Wallet = Extract<WalletView, { status: "ok" }>["wallets"][number];

const NO_ACCOUNT = "Could not read your Discord account.";

function inventoryBlocks(inv: Items): PanelBlock[] {
	const blocks: PanelBlock[] = [
		{
			items: [
				{ label: "Items", value: num(inv.total) },
				{
					currency: "credits",
					label: "Value",
					value: credits(inv.valueCents),
				},
				...(inv.held ? [{ label: "Held by games", value: num(inv.held) }] : []),
			],
			type: "tiles",
		},
	];
	blocks.push(
		inv.top.length
			? {
					head: "Most valuable",
					rows: inv.top.map((it) => ({
						currency: "credits",
						note: it.detail ? `${it.quality}, ${it.detail}` : it.quality,
						picture: it.image,
						text: it.name,
						values: [
							...(it.count > 1 ? [`${num(it.count)}×`] : []),
							credits(it.price),
						],
					})),
					type: "rows",
				}
			: {
					text: "Your inventory is empty. The shop and the market have items to start with.",
					type: "text",
				}
	);
	return blocks;
}

export const inventoryCommand =
	(ctx: CommandContext): Command =>
	async (i) => {
		const me = invoker(i);
		if (!me) {
			return notice(NO_ACCOUNT);
		}
		const inv = await ctx.backend.inventory(me.id);
		if (inv.status !== "ok") {
			return ctx.notLinked(
				"Your Discord is not linked to a Steam account, so there is no inventory to show."
			);
		}
		return panelReply(ctx, {
			blocks: inventoryBlocks(inv),
			buttons: [["Inventory", `/u/${inv.steamId}/inventory`]],
			name: "inventory",
			private: true,
			title: "Your inventory",
		});
	};

/* --------------------------------- wallet --------------------------------- */

const LABELS: Record<Wallet["currency"], string> = {
	credits: "Credits",
	gems: "Gems",
	luckycoins: "Lucky coins",
	tickets: "Reward tickets",
};

const amount = (w: Wallet, value: number) =>
	w.currency === "credits" ? credits(value) : num(value);

function changeNote(w: Wallet): string {
	if (w.change24h === 0) {
		return "No change in 24 hours";
	}
	const sign = w.change24h > 0 ? "+" : "-";
	return `${sign}${amount(w, Math.abs(w.change24h))} in 24 hours`;
}

export const walletCommand =
	(ctx: CommandContext): Command =>
	async (i) => {
		const me = invoker(i);
		if (!me) {
			return notice(NO_ACCOUNT);
		}
		const wallet = await ctx.backend.wallet(me.id);
		if (wallet.status !== "ok") {
			return ctx.notLinked(
				"Your Discord is not linked to a Steam account, so there is no wallet to show."
			);
		}
		return panelReply(ctx, {
			blocks: [
				{
					rows: wallet.wallets.map((w) => ({
						currency: w.currency,
						note: changeNote(w),
						text: LABELS[w.currency],
						values: [amount(w, w.balance)],
					})),
					type: "rows",
				},
			],
			// The wallet strip with the 30 day history is on the gems page.
			buttons: [["Wallet", "/bank"]],
			name: "wallet",
			private: true,
			title: "Your wallet",
		});
	};

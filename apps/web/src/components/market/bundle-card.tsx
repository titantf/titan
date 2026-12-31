"use client";

import { MYSTERYBOX_PREVIEW_ITEMS } from "@hype/contracts/market-limits";
import { compactNumber } from "@hype/contracts/number-format";
import { Badge } from "@hype/ui/components/badge";
import { Button, buttonVariants } from "@hype/ui/components/button";
import Link from "next/link";

import { ConfirmButton } from "@/components/core/confirm-button";
import { Credits } from "@/components/core/num";
import { ItemTile } from "@/components/items/item-tile";
import { RelativeTime } from "@/components/site/relative-time";
import { useT } from "@/i18n/provider";
import { BoxArt } from "./mysterybox-pack";
import type { Mysterybox } from "./types";
import { UserChip } from "./user-chip";
import "@/arcade.css";
import "@/arcade-box.css";

function Price({ cents, word }: { cents: number; word: string }) {
	return (
		<span className="inline-flex items-center">
			{word} (
			<Credits cents={cents} className="ml-0.5" />)
		</span>
	);
}

/** A bundle for sale: who sells it, its first items in view, and its price. */
export function BundleCard({
	box,
	busy,
	buying,
	onOpen,
	onShowContents,
	onWithdraw,
	own,
	signedIn,
}: {
	box: Mysterybox;
	/** Its seller's withdraw or "show contents" is running. */
	busy: boolean;
	buying: boolean;
	/** Every item, and the purchase (bundle-dialog.tsx). */
	onOpen: () => void;
	onShowContents: () => void;
	onWithdraw: () => void;
	own: boolean;
	signedIn: boolean;
}) {
	const t = useT();
	const more = box.itemCount - box.preview.length;
	return (
		<div className="box-card arcade-row-in flex flex-col gap-3 rounded-2xl bg-muted/40 p-3">
			<div className="flex gap-3">
				<BoxArt shaking={buying} />
				<div className="min-w-0 flex-1 space-y-1">
					<p className="truncate font-medium">{box.name}</p>
					<div className="flex items-center gap-2 text-muted-foreground text-xs">
						<UserChip user={box.seller} />
						<span>·</span>
						<span>
							<RelativeTime date={box.createdAt} />
						</span>
					</div>
					<div className="flex gap-1.5">
						<Badge variant="outline">
							{box.itemCount === 1
								? t("1 item")
								: t("{count} items", { count: compactNumber(box.itemCount) })}
						</Badge>
						{box.contentsShown ? null : <Badge>{t("Paused")}</Badge>}
					</div>
				</div>
			</div>
			<ul className="grid grid-cols-4 gap-1.5">
				{box.preview.map(({ id, item }) => (
					<li key={id}>
						<ItemTile item={item} size="fill" sizes="6rem" />
					</li>
				))}
			</ul>
			<Button
				className="self-start"
				onClick={onOpen}
				size="sm"
				variant="outline"
			>
				{more > 0 && box.preview.length === MYSTERYBOX_PREVIEW_ITEMS
					? t("See all {count} items", { count: box.itemCount })
					: t("See the items")}
			</Button>
			{box.message ? (
				<p className="line-clamp-3 whitespace-pre-line text-muted-foreground text-sm">
					{box.message}
				</p>
			) : null}
			{box.contentsShown ? null : (
				<p className="text-sm">
					{t(
						"Not for sale yet: buyers now see every item before they pay. Show what is in it, or take the items back."
					)}
				</p>
			)}
			<div className="mt-auto flex gap-2">
				{own && !box.contentsShown ? (
					<ConfirmButton
						busy={busy}
						className="flex-1"
						confirmLabel={t("Show contents")}
						description={t(
							"Everybody sees every item in it, and can buy it at the price you set."
						)}
						onConfirm={onShowContents}
						title={t('Show what is in "{name}"?', { name: box.name })}
						variant="default"
					>
						{t("Show contents")}
					</ConfirmButton>
				) : null}
				{own ? (
					<Button
						busy={busy}
						className="flex-1"
						onClick={onWithdraw}
						size="sm"
						variant="outline"
					>
						{t("Withdraw")}
					</Button>
				) : null}
				{!own && signedIn ? (
					<Button busy={buying} className="flex-1" onClick={onOpen} size="sm">
						<Price cents={box.price} word={t("Buy")} />
					</Button>
				) : null}
				{own || signedIn ? null : (
					<Link
						className={buttonVariants({ className: "flex-1", size: "sm" })}
						href="/login"
					>
						<Price cents={box.price} word={t("Sign in to buy")} />
					</Link>
				)}
			</div>
		</div>
	);
}

"use client";

import { plainText } from "@hype/contracts/colour-codes";
import { Button } from "@hype/ui/components/button";
import {
	Card,
	CardAction,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { useMutation, useQuery } from "@tanstack/react-query";
import { CreditCardIcon, GiftIcon } from "lucide-react";
import { useRef, useState } from "react";
import { useIsMinor } from "@/components/age/use-minor";
import { BirthdayGiftNote } from "@/components/birthday/birthday-gift-note";
import { CurrencyAmount } from "@/components/core/currency-amount";
import { usePurchaseMoment } from "@/components/core/micro/purchase-moment";
import { BrandCard } from "@/components/items/brand-cards/brand-card";
import { useBrandReveal } from "@/components/items/brand-cards/brand-card-reveal";
import { brandCardOf, giftSpec } from "@/components/items/brand-cards/spec";
import { OffFeedSwitch } from "@/components/items/off-feed-switch";
import { ShareToFeedButton } from "@/components/items/share/share-to-feed";
import { giftOf } from "@/components/items/share/shared-item";
import { ColouredText } from "@/components/name-tags/coloured-text";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { QueryView } from "@/components/site/query-state";
import { useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { steamSignInUrl } from "@/lib/steam-sign-in";
import { toast } from "@/lib/toast";
import { SAMPLE_GIFT_SHOP } from "./commerce-sample";
import { boughtWords, buyGift, currencyOf, type Kind } from "./gift-purchase";
import {
	useAttemptKeys,
	useCommerceMeta,
	useInvalidateCommerce,
} from "./hooks";
import { ItemCard } from "./item-card";
import { ITEM_TILES } from "./item-tiles";
import { ItemImage, QualityTag } from "./item-visuals";
import { OwnedCount } from "./owned-count";
import { startCheckout } from "./polar-checkout";
import { RecipientPicker } from "./recipient-picker";
import type { GiftShop, Recipient, ShopItem } from "./types";
import { toastError } from "./use-api-error";

/** The player behind a `?to=<steamId>` link, found with the recipient search. */
function usePresetRecipient(steamId: string | undefined) {
	const { data } = useQuery({
		enabled: !!steamId,
		queryFn: () =>
			api.get<{ items: Recipient[] }>("/api/commerce/recipients", {
				q: steamId ?? "",
			}),
		queryKey: ["commerce", "recipients", steamId],
		staleTime: 60_000,
	});
	return data?.items.find((r) => r.steamId === steamId) ?? null;
}

/** gifts.php: Titan+ gifts (gems), gift cards (credits), EXP packs (gems). */
export function GiftShopView({
	initial,
	item = null,
	to,
	occasion,
}: {
	initial?: GiftShop;
	/** The gift a shared link opens (`?item=`, #1429). */
	item?: string | null;
	/** SteamID64 from a "Send a gift" link: the recipient to start with. */
	to?: string;
	occasion?: "birthday";
}) {
	const { data, error, refetch } = useQuery({
		initialData: initial,
		queryFn: () => api.get<GiftShop>("/api/commerce/gifts"),
		queryKey: ["commerce", "gifts"],
	});
	const preset = usePresetRecipient(to);
	const { data: meta } = useCommerceMeta();
	// Card payments are 18+: hidden for a player who said they are under 18.
	const minor = useIsMinor();
	const [selected, setSelected] = useState<{
		item: ShopItem;
		kind: Kind;
	} | null>(() => giftOf(initial, item));

	return (
		<PageContainer className="max-w-7xl">
			<PageHeader
				description="Send Titan+ passes and gift cards to friends, or grab an EXP pack."
				title="Gift Shop"
			/>
			{preset && occasion === "birthday" ? (
				<BirthdayGiftNote name={preset.name} />
			) : null}
			<QueryView
				data={data}
				error={error}
				errorTitle="Couldn't load the gift shop"
				label="Loading the gift shop"
				onRetry={() => refetch()}
				sample={SAMPLE_GIFT_SHOP}
			>
				{(shop) => (
					<div className="space-y-8">
						<Section
							description="Paid in gems. The recipient activates it from their inventory."
							items={shop.plus}
							kind="plus"
							onSelect={setSelected}
							title="Titan+ gifts"
						/>
						<Section
							description="Paid in credits and delivered straight to the recipient."
							items={shop.giftcards}
							kind="giftcard"
							onSelect={setSelected}
							title="Gift cards"
						/>
						{meta?.checkout.giftcard && !minor ? <RealMoneyGiftCard /> : null}
						<Section
							description="Paid in gems. Use them from your inventory for bonus EXP."
							items={shop.exppacks}
							kind="exppack"
							onSelect={setSelected}
							title="EXP Packs"
						/>
						{meta?.checkout.expPack && !minor ? (
							<Card size="sm">
								<CardHeader>
									<CardTitle>EXP pack with card</CardTitle>
									<CardDescription>
										No gems? Buy an EXP pack securely through our payment
										partner.
									</CardDescription>
								</CardHeader>
								<CardContent>
									<Button
										onClick={() => startCheckout("exp-pack")}
										variant="outline"
									>
										<CreditCardIcon />
										Buy with card
									</Button>
								</CardContent>
							</Card>
						) : null}
					</div>
				)}
			</QueryView>
			<GiftDialog
				onClose={() => setSelected(null)}
				preset={preset}
				selected={selected}
			/>
		</PageContainer>
	);
}

function Section({
	title,
	description,
	items,
	kind,
	onSelect,
}: {
	title: string;
	description: string;
	items: ShopItem[];
	kind: Kind;
	onSelect: (s: { item: ShopItem; kind: Kind }) => void;
}) {
	return (
		<section className="space-y-3">
			<div>
				<h2 className="font-semibold">{title}</h2>
				<p className="text-muted-foreground text-sm">{description}</p>
			</div>
			{items.length === 0 ? (
				<Empty className="border border-dashed py-8">
					<EmptyHeader>
						<EmptyTitle>Nothing here yet</EmptyTitle>
						<EmptyDescription>Check back later.</EmptyDescription>
					</EmptyHeader>
				</Empty>
			) : (
				<div className={ITEM_TILES}>
					{items.map((item) => (
						<ItemCard
							footer={
								<Button
									className="w-full"
									onClick={() => onSelect({ item, kind })}
									size="sm"
									variant="secondary"
								>
									{kind === "exppack" ? null : <GiftIcon />}
									<CurrencyAmount
										amount={item.price}
										currency={currencyOf(kind)}
									/>
								</Button>
							}
							item={item}
							key={item.id}
							onInspect={() => onSelect({ item, kind })}
						/>
					))}
				</div>
			)}
		</section>
	);
}

/** Who the gift is for: the picker, or the buyer themself. */
function GiftRecipient({
	me,
	recipient,
	onChange,
}: {
	me: NonNullable<ReturnType<typeof useMe>["data"]>;
	recipient: Recipient | null;
	onChange: (recipient: Recipient | null) => void;
}) {
	return (
		<div className="space-y-1.5">
			<p className="font-medium text-xs">Recipient</p>
			<RecipientPicker onChange={onChange} value={recipient} />
			<button
				className="text-muted-foreground text-xs underline-offset-2 hover:underline"
				onClick={() =>
					onChange({
						avatar: me.user.image ?? "",
						id: me.user.id,
						name: `${me.user.name} (you)`,
						steamId: me.user.steamId ?? "",
					})
				}
				type="button"
			>
				Send to myself
			</button>
		</div>
	);
}

function GiftBuyButton({
	affordable,
	busy,
	kind,
	onBuy,
	price,
}: {
	affordable: boolean;
	/** Buying already, or no player picked yet. */
	busy: boolean;
	kind: Kind;
	onBuy: (button: HTMLElement) => void;
	price: number;
}) {
	return (
		<Button
			disabled={!affordable || busy}
			onClick={(e) => onBuy(e.currentTarget)}
		>
			{affordable ? (
				<>
					{kind === "exppack" ? "Buy" : "Send"} for
					<CurrencyAmount amount={price} currency={currencyOf(kind)} />
				</>
			) : (
				`Not enough ${currencyOf(kind)}`
			)}
		</Button>
	);
}

function GiftDialog({
	selected,
	onClose,
	preset,
}: {
	selected: { item: ShopItem; kind: Kind } | null;
	onClose: () => void;
	/** The player a birthday link is for, filled in to start with. */
	preset?: Recipient | null;
}) {
	const { data: me } = useMe();
	const invalidate = useInvalidateCommerce();
	// Undefined until the buyer picks: then the birthday link's player, if any.
	const [picked, setRecipient] = useState<Recipient | null | undefined>(
		undefined
	);
	const recipient = picked === undefined ? (preset ?? null) : picked;
	const [offFeed, setOffFeed] = useState(false);
	const toFriend = recipient !== null && recipient.id !== me?.user.id;
	const keepOff = toFriend && offFeed;
	const attempts = useAttemptKeys();
	const moment = usePurchaseMoment();
	const brandReveal = useBrandReveal();
	const buyButton = useRef<HTMLElement | null>(null);
	const what = selected
		? `${selected.kind}:${selected.item.id}:${recipient?.id ?? ""}:${keepOff}`
		: "";
	const buy = useMutation({
		mutationFn: () => {
			if (!selected) {
				throw new Error("nothing selected");
			}
			return buyGift(selected, recipient, attempts.keyFor(what), keepOff);
		},
		onError: (e) => {
			attempts.settle(what, e);
			toastError(e);
		},
		onSuccess: async (res) => {
			const words = boughtWords(res);
			const card = selected
				? brandCardOf(selected.item.image, selected.item.name)
				: null;
			if (selected && card) {
				// Our own cards turn over in front of the buyer before they go.
				brandReveal.reveal({
					line: res.recipient
						? `On its way to ${res.recipient.name}`
						: "Added to your inventory",
					quality: selected.item.quality,
					spec: card,
					title: selected.item.name,
				});
			} else {
				moment.celebrate({
					// A Titan+ pass is a big buy.
					big: selected?.kind === "plus",
					from: buyButton.current,
					label: words.label,
					stamp: words.stamp,
				});
			}
			toast.success(words.toast);
			attempts.done(what);
			setRecipient(undefined);
			setOffFeed(false);
			onClose();
			await invalidate();
		},
	});

	if (!selected) {
		// The moment outlives the dialog it was bought in.
		return (
			<>
				{moment.layer}
				{brandReveal.layer}
			</>
		);
	}
	const { item, kind } = selected;
	const balance =
		kind === "giftcard"
			? (me?.balances.credits ?? 0)
			: (me?.balances.gems ?? 0);
	const affordable = balance >= item.price;
	const needsRecipient = kind !== "exppack";

	return (
		<>
			{moment.layer}
			{brandReveal.layer}
			<Dialog
				onOpenChange={(open) => {
					if (!open) {
						onClose();
					}
				}}
				open
			>
				<DialogContent>
					<DialogHeader>
						<DialogTitle>
							<ColouredText text={item.name} />
						</DialogTitle>
						<DialogDescription className="flex gap-3" render={<div />}>
							<QualityTag quality={item.quality} />
							<OwnedCount className="self-center text-xs" itemId={item.id} />
						</DialogDescription>
					</DialogHeader>
					<div className="flex gap-3">
						<ItemImage
							className="size-24 shrink-0"
							image={item.image}
							name={plainText(item.name)}
							// The dialog already shows this item in full: no preview card.
							preview={null}
							quality={item.quality}
							sizes="96px"
						/>
						<p className="whitespace-pre-line text-muted-foreground text-sm">
							{item.description}
						</p>
					</div>
					{needsRecipient && me ? (
						<GiftRecipient
							me={me}
							onChange={setRecipient}
							recipient={recipient}
						/>
					) : null}
					{needsRecipient && toFriend ? (
						<OffFeedSwitch checked={offFeed} onCheckedChange={setOffFeed} />
					) : null}
					<DialogFooter>
						<ShareToFeedButton
							name={item.name}
							size="default"
							target={{ place: "gifts", ref: item.id }}
							variant="ghost"
						/>
						{me ? (
							<GiftBuyButton
								affordable={affordable}
								busy={buy.isPending || (needsRecipient && !recipient)}
								kind={kind}
								onBuy={(button) => {
									buyButton.current = button;
									buy.mutate();
								}}
								price={item.price}
							/>
						) : (
							<Button
								nativeButton={false}
								render={<a href={steamSignInUrl("/gifts")} />}
							>
								Sign in to buy
							</Button>
						)}
					</DialogFooter>
				</DialogContent>
			</Dialog>
		</>
	);
}

function RealMoneyGiftCard() {
	const { data: me } = useMe();
	const [recipient, setRecipient] = useState<Recipient | null>(null);
	const [pending, setPending] = useState(false);
	return (
		<Card size="sm">
			<CardHeader>
				<CardTitle>Digital gift card</CardTitle>
				<CardDescription>
					Pay by card and get a redeemable code worth site credits. Optionally
					pick a friend and we will send them the code.
				</CardDescription>
				<CardAction className="aspect-[1000/630] w-28 sm:w-36">
					<BrandCard label="Digital gift card" spec={giftSpec(null)} />
				</CardAction>
			</CardHeader>
			<CardContent className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
				{me ? (
					<RecipientPicker onChange={setRecipient} value={recipient} />
				) : (
					<div />
				)}
				<Button
					disabled={pending || !me}
					onClick={async () => {
						setPending(true);
						await startCheckout("giftcard", { recipientId: recipient?.id });
						setPending(false);
					}}
				>
					<CreditCardIcon />
					{me ? "Buy gift card" : "Sign in to buy"}
				</Button>
			</CardContent>
		</Card>
	);
}

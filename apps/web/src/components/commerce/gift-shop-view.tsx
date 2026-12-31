"use client";

import { shownName } from "@hype/contracts/colour-codes";
import type { FriendWishlists } from "@hype/contracts/wishlist";
import { Button } from "@hype/ui/components/button";
import {
	Card,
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
import { RecipientPicker } from "@/components/commerce/recipient-picker";
import { usePurchaseMoment } from "@/components/core/micro/purchase-moment";
import { useBrandReveal } from "@/components/items/brand-cards/brand-card-reveal";
import { brandCardOf } from "@/components/items/brand-cards/spec";
import { ItemTile } from "@/components/items/item-tile";
import { OffFeedSwitch } from "@/components/items/off-feed-switch";
import { ShareToFeedButton } from "@/components/items/share/share-to-feed";
import { giftOf } from "@/components/items/share/shared-item";
import { ColouredText } from "@/components/name-tags/coloured-text";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { QueryView } from "@/components/site/query-state";
import { SignInLink } from "@/components/site/sign-in-link";
import { FriendsWishlists } from "@/components/wishlist/friends-wishlists";
import { useKeptChoices } from "@/hooks/use-kept-choices";
import { useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { toast } from "@/lib/toast";
import { SAMPLE_GIFT_SHOP } from "./commerce-sample";
import {
	GiftBuyButton,
	type GiftChoices,
	GiftPrice,
	giftPlace,
} from "./gift-buy-button";
import {
	boughtWords,
	buyGift,
	currencyOf,
	giftPrice,
	giftSignInPath,
	type Kind,
} from "./gift-purchase";
import {
	GIFTS_KEY,
	useAttemptKeys,
	useCommerceMeta,
	useInvalidateCommerce,
	useShowNewPrice,
} from "./hooks";
import { ItemCard } from "./item-card";
import { ITEM_TILES } from "./item-tiles";
import { QualityTag } from "./item-visuals";
import { OwnedCount } from "./owned-count";
import { useCheckout } from "./polar-checkout";
import { RealMoneyGiftCard } from "./real-money-gift-card";
import { MissingNote } from "./swap/get-currency-button";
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
	friends,
	initial,
	item = null,
	to,
	occasion,
}: {
	/** Friends with a wishlist, for a signed-in player. */
	friends?: FriendWishlists;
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
		queryKey: GIFTS_KEY,
	});
	const preset = usePresetRecipient(to);
	const { data: meta } = useCommerceMeta();
	// Card payments are 18+: hidden for a player who said they are under 18.
	const minor = useIsMinor();
	const checkout = useCheckout();
	const [selected, setSelected] = useState<{
		item: ShopItem;
		kind: Kind;
	} | null>(() => giftOf(initial, item));
	// Its price as the list has it now, not as it was when it was opened.
	const opened = selected && (giftOf(data, selected.item.id) ?? selected);

	return (
		<PageContainer className="max-w-7xl">
			<PageHeader
				description="Send friends something they really want."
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
						<FriendsWishlists initial={friends} />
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
							description="Paid in gems. Use one from your inventory for exactly the XP on its label. Boosts don't apply."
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
										busy={checkout.pending}
										onClick={() => checkout.start("exp-pack")}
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
				selected={opened}
				signInPath={
					opened ? giftSignInPath(opened.item, { occasion, to }) : "/gifts"
				}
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
									<GiftPrice item={item} kind={kind} />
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

/** The gift that was sent, whatever the window shows by now. */
interface SentGift {
	gift: { item: ShopItem; kind: Kind };
	keepOff: boolean;
	recipient: Recipient | null;
	scope: string;
}

function GiftDialog({
	selected,
	onClose,
	preset,
	signInPath,
}: {
	selected: { item: ShopItem; kind: Kind } | null;
	onClose: () => void;
	/** The player a birthday link is for, filled in to start with. */
	preset?: Recipient | null;
	/** Where signing in to buy comes back to. */
	signInPath: string;
}) {
	const { data: me } = useMe();
	const invalidate = useInvalidateCommerce();
	// Undefined until the buyer picks: then the birthday link's player, if any.
	const [picked, setRecipient] = useState<Recipient | null | undefined>(
		undefined
	);
	const recipient = picked === undefined ? (preset ?? null) : picked;
	const [offFeed, setOffFeed] = useState(false);
	// Back from getting credits or gems: the same friend again (#2057).
	useKeptChoices<GiftChoices>(
		selected ? giftPlace(selected.item) : null,
		true,
		(kept) => {
			setRecipient(kept.recipient ?? undefined);
			setOffFeed(kept.offFeed === true);
		}
	);
	const toFriend = recipient !== null && recipient.id !== me?.user.id;
	const keepOff = toFriend && offFeed;
	const attempts = useAttemptKeys();
	const showNewPrice = useShowNewPrice();
	const moment = usePurchaseMoment();
	const brandReveal = useBrandReveal();
	const buyButton = useRef<HTMLElement | null>(null);
	const what = selected
		? `${selected.kind}:${selected.item.id}:${giftPrice(selected.item, selected.kind)}:${recipient?.id ?? ""}:${keepOff}`
		: "";
	const buy = useMutation({
		mutationFn: (sent: SentGift) =>
			buyGift(
				sent.gift,
				sent.recipient,
				attempts.keyFor(sent.scope),
				sent.keepOff
			),
		onError: (e, { gift, scope }) => {
			attempts.settle(scope, e);
			showNewPrice(e, gift.item.id);
			toastError(e);
		},
		onSuccess: (res, { gift, scope }) => {
			// This gift is done, also when its window was closed meanwhile: the
			// same one again is a new gift.
			attempts.done(scope);
			const words = boughtWords(res);
			const card = brandCardOf(gift.item.image, gift.item.name);
			if (card) {
				// Our own cards turn over in front of the buyer before they go.
				brandReveal.reveal({
					line: res.recipient
						? `On its way to ${res.recipient.name}`
						: "Added to your inventory",
					quality: gift.item.quality,
					spec: card,
					title: gift.item.name,
				});
			} else {
				moment.celebrate({
					// A Titan+ pass is a big buy.
					big: gift.kind === "plus",
					from: buyButton.current,
					label: words.label,
					stamp: words.stamp,
				});
			}
			toast.success(words.toast);
			// Another gift can be open by now: it stays as it is.
			if (!selected || what === scope) {
				setRecipient(undefined);
				setOffFeed(false);
				onClose();
			}
			invalidate();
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
	const price = giftPrice(item, kind);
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
							<ColouredText text={shownName(item)} />
						</DialogTitle>
						<DialogDescription className="flex gap-3" render={<div />}>
							<QualityTag quality={item.quality} />
							<OwnedCount className="self-center text-xs" itemId={item.id} />
						</DialogDescription>
					</DialogHeader>
					<div className="flex gap-3">
						<ItemTile
							item={item}
							// The dialog already shows this item in full: no preview card.
							preview={false}
							size={96}
							tooltip={false}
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
					{me && balance < price ? (
						<MissingNote
							amount={price - balance}
							className="text-muted-foreground text-sm sm:text-right"
							currency={currencyOf(kind)}
							price={price}
						/>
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
								balance={balance}
								busy={buy.isPending || (needsRecipient && !recipient)}
								choices={{ offFeed, recipient }}
								item={item}
								kind={kind}
								onBuy={(button) => {
									buyButton.current = button;
									buy.mutate({
										gift: selected,
										keepOff,
										recipient,
										scope: what,
									});
								}}
							/>
						) : (
							<Button
								nativeButton={false}
								render={<SignInLink callbackURL={signInPath} />}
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

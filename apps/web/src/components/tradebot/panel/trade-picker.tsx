"use client";

import {
	BOT_PRODUCTS,
	type BotItem,
	type BotOrderRequest,
	type BotProduct,
} from "@hype/contracts/bot-exchange";
import { Alert, AlertDescription, AlertTitle } from "@hype/ui/components/alert";
import { Button } from "@hype/ui/components/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardFooter,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import { Input } from "@hype/ui/components/input";
import { Spinner } from "@hype/ui/components/spinner";
import { ToggleGroup, ToggleGroupItem } from "@hype/ui/components/toggle-group";
import { cn } from "@hype/ui/lib/utils";
import { TriangleAlertIcon } from "lucide-react";
import { type ReactNode, useState } from "react";

import type { KeyOrder, TradebotConfig } from "../types";
import { ProductAmount } from "./product-amount";
import { TradeSides } from "./trade-sides";
import {
	type Choice,
	closedNotice,
	itemsFor,
	itemsLabel,
	maxAmount,
	PRODUCT_NAMES,
	planSavings,
	productLabel,
	quote,
} from "./view";

const ON =
	"flex-1 aria-pressed:bg-brand aria-pressed:text-brand-foreground aria-pressed:hover:bg-brand";
const ITEM_NAMES: Record<BotItem, string> = {
	keys: "TF2 keys",
	refined: "Refined Metal",
};
/** Amounts one tap away. */
const QUICK_AMOUNTS = [1, 5, 10, 30];

/** One fixed offer (a credit package, a Titan+ plan). */
function OfferTile({
	get,
	give,
	note,
	onPick,
	picked,
}: {
	get: ReactNode;
	give: string;
	note?: string;
	onPick: () => void;
	picked: boolean;
}) {
	return (
		<button
			aria-pressed={picked}
			className={cn(
				"rounded-lg bg-tint p-3 text-left outline-none transition-colors hover:bg-tint-strong focus-visible:ring-2 focus-visible:ring-ring",
				picked && "ring-1 ring-brand"
			)}
			onClick={onPick}
			type="button"
		>
			<p className="font-semibold">{get}</p>
			<p className="text-muted-foreground text-sm">{give}</p>
			{note ? <p className="mt-1 text-success text-xs">{note}</p> : null}
		</button>
	);
}

function Field({ children, label }: { children: ReactNode; label: string }) {
	return (
		<div className="space-y-2">
			<p className="font-medium text-sm">{label}</p>
			{children}
		</div>
	);
}

/** How much: packages for credits, plans or months for Titan+, any number for gems. */
function AmountField({
	choice,
	config,
	raw,
	setRaw,
}: {
	choice: Choice;
	config: TradebotConfig;
	raw: string;
	setRaw: (raw: string) => void;
}) {
	const { give, want } = choice;
	const max = maxAmount(config, choice);
	const input = (label: string) => (
		<Input
			aria-label={label}
			className="w-28"
			inputMode="numeric"
			max={max}
			min={1}
			onChange={(e) => setRaw(e.target.value)}
			type="number"
			value={raw}
		/>
	);
	if (want === "credits") {
		return (
			<Field label="Package">
				<div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
					{config.exchange.creditPackages.map((pack) => (
						<OfferTile
							get={
								<ProductAmount
									months={0}
									payout={pack.creditsCents}
									product="credits"
								/>
							}
							give={itemsLabel("refined", pack.refined)}
							key={pack.refined}
							onPick={() => setRaw(String(pack.refined))}
							picked={choice.amount === pack.refined}
						/>
					))}
				</div>
			</Field>
		);
	}
	if (want === "plus") {
		return (
			<Field label="How long">
				<div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
					{config.plans.map((plan) => {
						const saved = planSavings(config, plan);
						return (
							<OfferTile
								get={productLabel("plus", 0, plan.months)}
								give={itemsLabel("keys", plan.keys)}
								key={plan.months}
								note={saved > 0 ? `Save ${itemsLabel("keys", saved)}` : ""}
								onPick={() => setRaw(String(plan.months))}
								picked={choice.amount === plan.months}
							/>
						);
					})}
				</div>
				<div className="flex items-center gap-2 text-muted-foreground text-sm">
					{input("Months of Titan+")}
					<span>months, up to {max}</span>
				</div>
			</Field>
		);
	}
	return (
		<Field label={`How many ${ITEM_NAMES[give]}`}>
			<div className="flex flex-wrap items-center gap-2">
				{input(`${ITEM_NAMES[give]} to send`)}
				{QUICK_AMOUNTS.filter((n) => n <= max).map((n) => (
					<Button
						aria-pressed={choice.amount === n}
						key={n}
						onClick={() => setRaw(String(n))}
						size="sm"
						variant={choice.amount === n ? "secondary" : "outline"}
					>
						{n}
					</Button>
				))}
				<span className="text-muted-foreground text-xs">
					Up to {max} per trade
				</span>
			</div>
		</Field>
	);
}

const START: Record<BotProduct, string> = { credits: "", gems: "5", plus: "1" };

/** A new trade: what you want, what you pay with, how much, then "Start trade". */
export function TradePicker({
	config,
	creating,
	firstTimeOffer,
	initialWant,
	last,
	lifetime,
	onStart,
}: {
	config: TradebotConfig;
	creating: boolean;
	/** The first Titan+ payment gets a bonus month (said before paying). */
	firstTimeOffer: boolean;
	initialWant: BotProduct;
	/** The order that just closed, to say what happened to it. */
	last: KeyOrder | null;
	/** Lifetime Titan+: months would buy nothing. */
	lifetime: boolean;
	onStart: (request: BotOrderRequest) => void;
}) {
	const [want, setWant] = useState(initialWant);
	const [preferred, setPreferred] = useState<BotItem>("refined");
	const [raw, setRaw] = useState(START);
	const items = itemsFor(config, want);
	const give = items.includes(preferred) ? preferred : (items[0] ?? "refined");
	const firstPack = String(config.exchange.creditPackages[0]?.refined ?? "");
	const text = want === "credits" ? raw.credits || firstPack : raw[want];
	const choice: Choice = { amount: Number(text), give, want };
	const offer = quote(config, choice);
	const closed = last ? closedNotice(last) : null;
	const nothingToBuy = want === "plus" && lifetime;

	return (
		<Card size="sm">
			<CardHeader>
				<CardTitle>Trade with our Steam bot</CardTitle>
				<CardDescription>
					Pick what you want and how you pay. The bot checks your Steam offer
					and adds it to your account right after the trade.
				</CardDescription>
			</CardHeader>
			<CardContent className="space-y-5">
				{closed ? (
					<Alert>
						<TriangleAlertIcon />
						<AlertTitle>{closed.title}</AlertTitle>
						<AlertDescription>{closed.message}</AlertDescription>
					</Alert>
				) : null}
				<Field label="You want">
					<ToggleGroup
						aria-label="You want"
						className="w-full sm:max-w-md"
						onValueChange={(value) => {
							if (value[0]) {
								setWant(value[0] as BotProduct);
							}
						}}
						value={[want]}
						variant="outline"
					>
						{BOT_PRODUCTS.map((product) => (
							<ToggleGroupItem className={ON} key={product} value={product}>
								{PRODUCT_NAMES[product]}
							</ToggleGroupItem>
						))}
					</ToggleGroup>
				</Field>
				{nothingToBuy ? (
					<p className="rounded-lg bg-tint p-3 text-sm">
						You already have lifetime Titan+, so there is nothing to pay for.
						Thank you for your support!
					</p>
				) : (
					<>
						<Field label="You pay with">
							<ToggleGroup
								aria-label="You pay with"
								className="w-full sm:max-w-md"
								onValueChange={(value) => {
									if (value[0]) {
										setPreferred(value[0] as BotItem);
									}
								}}
								value={[give]}
								variant="outline"
							>
								{items.map((item) => (
									<ToggleGroupItem className={ON} key={item} value={item}>
										{ITEM_NAMES[item]}
									</ToggleGroupItem>
								))}
							</ToggleGroup>
						</Field>
						<AmountField
							choice={choice}
							config={config}
							raw={text}
							setRaw={(next) => setRaw((all) => ({ ...all, [want]: next }))}
						/>
						{want === "plus" && firstTimeOffer ? (
							<p className="rounded-lg bg-tint p-3 text-sm">
								First subscription? You get <strong>one extra month</strong> for
								free on top of the months you pay for.
							</p>
						) : null}
						<TradeSides
							count={offer?.count ?? 1}
							get={
								offer ? (
									<ProductAmount
										months={offer.months}
										payout={offer.payout}
										product={want}
									/>
								) : (
									"Pick an amount"
								)
							}
							give={give}
							giveText={offer?.give ?? "Pick an amount"}
							want={want}
						/>
					</>
				)}
				<p className="text-muted-foreground text-xs">
					Send exactly these items and ask for nothing back. Your Steam account
					needs the Steam Guard Mobile Authenticator, or Steam puts the trade on
					hold. You have {config.orderTtlMinutes} minutes to send the offer.
				</p>
			</CardContent>
			<CardFooter>
				<Button
					disabled={!offer || nothingToBuy || creating}
					onClick={() => offer && onStart(offer.request)}
				>
					{creating ? <Spinner /> : null}
					Start trade
				</Button>
			</CardFooter>
		</Card>
	);
}

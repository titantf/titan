"use client";

// "Open N of this chest" (#1077): one row per kind the player holds, with
// its count from the server (every kind, not only the drawn page), and the
// same amount field in a chest's inspect window.
import { plainText } from "@hype/contracts/colour-codes";
import type { ChestKind } from "@hype/contracts/inventory";
import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { cn } from "@hype/ui/lib/utils";
import { PackageOpenIcon } from "lucide-react";
import {
	type ComponentProps,
	type FormEvent,
	type ReactNode,
	useState,
} from "react";
import { Num } from "@/components/core/num";
import { ItemPicture } from "@/components/items/item-picture";
import { ColouredText } from "@/components/name-tags/coloured-text";
import { useT } from "@/i18n/provider";
import { formatNumber } from "@/lib/format";
import { qualityTextColor } from "@/lib/name-color";
import { toast } from "@/lib/toast";
import { chestLabel } from "./chest-label";
import { kindAmount } from "./open-chests";
import { useChestList } from "./use-chest-list";

/** What the button says of a kind that is opened, or hatched (#1997). */
export interface KindWords {
	icon: ReactNode;
	/** "You only have 3 of this egg." */
	noun: string;
	/** "Hatch" */
	verb: string;
}

const OPEN: KindWords = {
	icon: <PackageOpenIcon />,
	noun: "chest",
	verb: "Open",
};

/** How many of one kind to open: a number (one when left empty), or all. */
export function KindAmount({
	kind,
	busy,
	className,
	disabled,
	onOpen,
	size = "sm",
	variant = "secondary",
	words = OPEN,
}: {
	kind: Pick<ChestKind, "count" | "function" | "name" | "quality">;
	busy: boolean;
	className?: string;
	disabled?: boolean;
	onOpen: (count: number) => void;
	words?: KindWords;
} & Pick<ComponentProps<typeof Button>, "size" | "variant">) {
	const t = useT();
	const [amount, setAmount] = useState("");

	function submit(event: FormEvent) {
		event.preventDefault();
		const n = kindAmount(amount, kind, words.noun);
		if (typeof n === "string") {
			toast.error(n);
			return;
		}
		onOpen(n);
		setAmount("");
	}

	return (
		<form
			className={cn("flex items-center gap-2", className)}
			onSubmit={submit}
		>
			{kind.count > 1 ? (
				<>
					<Input
						aria-label={`How many ${plainText(chestLabel(kind))} to ${words.verb.toLowerCase()}`}
						className="w-20 flex-1 sm:flex-none"
						inputMode="numeric"
						onChange={(e) => setAmount(e.target.value)}
						placeholder="1"
						value={amount}
					/>
					<Button
						// One width for every kind, so the number boxes line up.
						className="min-w-20 tabular-nums"
						onClick={() => setAmount(String(kind.count))}
						size={size}
						type="button"
						variant="ghost"
					>
						{t("All {count}", { count: formatNumber(kind.count) })}
					</Button>
				</>
			) : null}
			<Button
				busy={busy}
				disabled={disabled}
				size={size}
				type="submit"
				variant={variant}
			>
				{words.icon}
				{t(words.verb)}
			</Button>
		</form>
	);
}

/** One kind the player holds: its picture, name and count, and what to do. */
export function KindRow({
	children,
	kind,
}: {
	children: ReactNode;
	kind: ChestKind;
}) {
	return (
		<li className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2">
			<div className="size-10 shrink-0">
				<ItemPicture
					alt={plainText(chestLabel(kind))}
					count={kind.count}
					item={kind}
				/>
			</div>
			<div className="min-w-0 flex-1">
				<p
					className="truncate font-medium text-sm"
					style={{ color: qualityTextColor(kind.quality) }}
				>
					<ColouredText text={chestLabel(kind)} />
				</p>
				<p className="text-muted-foreground text-xs">
					<Num value={kind.count} /> owned
				</p>
			</div>
			{children}
		</li>
	);
}

/** Every kind of chest the player holds, each openable N at a time. */
export function ChestKinds({
	kinds,
	busy,
	onOpen,
}: {
	kinds: ChestKind[];
	busy: boolean;
	onOpen: (kind: ChestKind, count: number) => void;
}) {
	const t = useT();
	if (kinds.length === 0) {
		return null;
	}
	return (
		<section aria-label={t("Open by kind")}>
			<ul className="divide-y rounded-xl bg-card">
				{kinds.map((kind) => (
					<KindRow key={kind.itemId} kind={kind}>
						<KindAmount
							busy={busy}
							// On a phone the amount gets its own line, the name the first.
							className={kind.count > 1 ? "max-sm:w-full" : "max-sm:ml-auto"}
							kind={kind}
							onOpen={(count) => onOpen(kind, count)}
						/>
					</KindRow>
				))}
			</ul>
		</section>
	);
}

/**
 * In a chest's inspect window, for a player who holds more of the same kind:
 * open several of them at once.
 */
export function OpenManyPanel({
	itemId,
	busy,
	onOpen,
}: {
	itemId: string;
	busy: boolean;
	onOpen: (count: number) => void;
}) {
	const kind = useChestList().kinds.find((k) => k.itemId === itemId);
	if (!kind || kind.count < 2) {
		return null;
	}
	return (
		<div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted px-3 py-2">
			<p className="text-sm">
				You have <Num value={kind.count} /> of this chest
			</p>
			<KindAmount busy={busy} kind={kind} onOpen={onOpen} />
		</div>
	);
}

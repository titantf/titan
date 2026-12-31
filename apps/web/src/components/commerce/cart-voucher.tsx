"use client";

import { VOUCHER_CODE_MAX_LENGTH } from "@hype/contracts/voucher-discount";
import type { CartVoucher, MyVouchers } from "@hype/contracts/vouchers";
import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { Label } from "@hype/ui/components/label";
import { useQuery } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { useFormErrors } from "@/hooks/use-form-errors";
import { useRefocusOnChange } from "@/hooks/use-refocus";
import { api } from "@/lib/api-client";
import { countLabel, formatDateTime } from "@/lib/format";

import {
	type SetVoucher,
	useSetVoucher,
	VOUCHERS_KEY,
} from "./use-set-voucher";
import { coversText, discountText, PROBLEM_TEXT } from "./voucher-text";

const CODE_ID = "cart-voucher-code";

/** The voucher in the cart: what it takes off, or why it takes nothing off. */
function InCart({
	busy,
	onRemove,
	voucher,
}: {
	busy: boolean;
	onRemove: () => void;
	voucher: CartVoucher;
}) {
	return (
		<div className="flex items-start justify-between gap-3 rounded-lg bg-tint p-3">
			<div className="min-w-0 space-y-0.5 text-sm">
				<p className="break-words font-medium">{voucher.name}</p>
				<p className="text-muted-foreground text-xs">
					{discountText(voucher)}. {coversText(voucher.items)}.
				</p>
				{voucher.problem ? (
					<p className="text-destructive text-xs" role="status">
						{PROBLEM_TEXT[voucher.problem]}
					</p>
				) : (
					<p className="text-muted-foreground text-xs">
						Works until {formatDateTime(voucher.expiresAt)}
					</p>
				)}
			</div>
			<Button
				aria-label={`Remove ${voucher.name}`}
				busy={busy}
				className="h-11 shrink-0"
				onClick={onRemove}
				type="button"
				variant="ghost"
			>
				Remove
			</Button>
		</div>
	);
}

/** How many I own; the birthday gift is no item, so it has no copies. */
const ownedText = ({ count, gift }: MyVouchers["items"][number]): string =>
	gift ? "A gift from titan.tf" : countLabel(count, "copy", "copies");

/** Type a code, or use a voucher from the inventory. */
function AddVoucher({ busy, set }: { busy: boolean; set: SetVoucher }) {
	const form = useFormErrors();
	const [code, setCode] = useState("");
	const { data, error, isFetching, refetch } = useQuery({
		queryFn: () => api.get<MyVouchers>("/api/commerce/vouchers"),
		queryKey: VOUCHERS_KEY,
	});
	return (
		<>
			<form
				className="space-y-1.5"
				noValidate
				onSubmit={form.onSubmit(
					() => set({ code: code.trim() }, () => setCode("")),
					() => ({ [CODE_ID]: code.trim() ? null : "Enter a code first." })
				)}
			>
				<Label className="text-xs" htmlFor={CODE_ID}>
					Voucher code (optional)
				</Label>
				<div className="flex gap-2">
					<Input
						autoCapitalize="off"
						autoComplete="off"
						className="h-11 min-w-0 flex-1 text-base tracking-wide"
						id={CODE_ID}
						maxLength={VOUCHER_CODE_MAX_LENGTH}
						onChange={(e) => {
							setCode(e.target.value);
							form.clear(CODE_ID);
						}}
						spellCheck={false}
						value={code}
						{...form.invalid(CODE_ID)}
					/>
					<Button
						busy={busy}
						className="h-11"
						type="submit"
						variant="secondary"
					>
						Apply
					</Button>
				</div>
				{form.error(CODE_ID)}
			</form>
			{!data && error ? (
				<div
					className="flex flex-wrap items-center justify-between gap-3 text-sm"
					role="alert"
				>
					<p>Couldn't load your vouchers.</p>
					<Button
						busy={isFetching}
						className="h-11"
						onClick={() => refetch()}
						type="button"
						variant="outline"
					>
						Try again
					</Button>
				</div>
			) : null}
			{data && data.items.length > 0 ? (
				<div className="space-y-1.5">
					<p className="font-medium text-xs">Your vouchers</p>
					<ul className="max-h-60 space-y-1 overflow-y-auto">
						{data.items.map((voucher) => (
							<li
								className="flex items-center justify-between gap-3 rounded-lg bg-tint p-3"
								key={voucher.id}
							>
								<div className="min-w-0 text-sm">
									<p className="break-words font-medium">{voucher.name}</p>
									<p className="text-muted-foreground text-xs">
										{discountText(voucher)}. {coversText(voucher.items)}. Until{" "}
										{formatDateTime(voucher.expiresAt)}. {ownedText(voucher)}.
									</p>
								</div>
								<Button
									aria-label={`Use ${voucher.name}`}
									busy={busy}
									className="h-11 shrink-0"
									onClick={() => set({ voucherId: voucher.id })}
									type="button"
									variant="secondary"
								>
									Use
								</Button>
							</li>
						))}
					</ul>
				</div>
			) : null}
		</>
	);
}

/**
 * Checkout: the one voucher of the cart (#202). It is used up only when the
 * purchase succeeds.
 */
export function CartVoucherBox({ voucher }: { voucher?: CartVoucher }) {
	const { isPending, set } = useSetVoucher();
	const box = useRef<HTMLElement>(null);
	// The pressed button makes way for the voucher, or for the form. The box and
	// not its field: that would open the keyboard of a phone.
	useRefocusOnChange(voucher?.id ?? null, box);
	return (
		<section
			aria-label="Voucher"
			className="space-y-3 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring"
			ref={box}
			tabIndex={-1}
		>
			{voucher ? (
				<InCart
					busy={isPending}
					onRemove={() => set({ remove: true })}
					voucher={voucher}
				/>
			) : (
				<AddVoucher busy={isPending} set={set} />
			)}
		</section>
	);
}

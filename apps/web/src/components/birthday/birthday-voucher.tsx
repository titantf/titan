"use client";

import type { MyVouchers } from "@hype/contracts/vouchers";
import { Button } from "@hype/ui/components/button";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "next/navigation";

import {
	useSetVoucher,
	VOUCHERS_KEY,
} from "@/components/commerce/use-set-voucher";
import { useI18n, useT } from "@/i18n/provider";
import { api } from "@/lib/api-client";
import { formatCreditsFull, formatDate } from "@/lib/format";

import { BirthdayBox } from "./birthday-package";
import { newestGift } from "./birthday-voucher-gift";
import "@/birthday-cake.css";

/**
 * The birthday banner's line about this year's shop voucher (#2047). One press
 * puts it in the cart and opens the shop; it is used up only by a purchase.
 * Used or expired, it leaves the list and the line goes away.
 */
export function BirthdayVoucher({ initial }: { initial?: MyVouchers }) {
	const t = useT();
	const { lang } = useI18n();
	const router = useRouter();
	const { isPending, set } = useSetVoucher();
	const { data } = useQuery({
		initialData: initial,
		queryFn: () => api.get<MyVouchers>("/api/commerce/vouchers"),
		queryKey: VOUCHERS_KEY,
	});
	const gift = newestGift(data);
	if (!gift) {
		return null;
	}
	const amount =
		gift.kind === "percent" ? `${gift.value}%` : formatCreditsFull(gift.value);
	return (
		<div
			className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-2xl bg-white/8 p-3 sm:flex-nowrap sm:pr-4"
			lang={lang}
		>
			<BirthdayBox size={56} />
			<div className="min-w-0 flex-1">
				<p className="font-bold">{t("{amount} off in the shop", { amount })}</p>
				<p className="text-sm text-white/75">
					{t(
						"Your gift from titan.tf. It works for one purchase until {date}.",
						{ date: formatDate(gift.expiresAt) }
					)}
				</p>
			</div>
			<Button
				busy={isPending}
				className="bday-gift-button h-11 w-full shrink-0 text-[#121212] hover:text-[#121212] sm:w-auto"
				onClick={() => set({ voucherId: gift.id }, () => router.push("/shop"))}
				type="button"
			>
				{t("Use in the shop")}
			</Button>
		</div>
	);
}

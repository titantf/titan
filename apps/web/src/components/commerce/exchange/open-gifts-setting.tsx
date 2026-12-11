"use client";

import { Switch } from "@hype/ui/components/switch";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SettingRow } from "@/components/core/setting-controls";
import { api } from "@/lib/api-client";
import { toast } from "@/lib/toast";

import { toastError } from "../use-api-error";
import type { GiftSetting } from "./types";

const KEY = ["commerce", "gift-setting", "own"] as const;

/**
 * "Let anyone send me gifts" (off by default). On: a player may open a trade
 * offer that asks for nothing without having the trade link. Offers that ask
 * for anything still need the link, and every offer still has to be accepted.
 */
export function OpenGiftsSetting() {
	const queryClient = useQueryClient();
	const { data, error } = useQuery({
		queryFn: () => api.get<GiftSetting>("/api/commerce/gift-setting"),
		queryKey: KEY,
	});
	const save = useMutation({
		mutationFn: (openGifts: boolean) =>
			api.put<GiftSetting>("/api/commerce/gift-setting", { openGifts }),
		onError: (e) => toastError(e),
		onSuccess: (res) => {
			queryClient.setQueryData(KEY, res);
			toast.success(
				res.openGifts
					? "Anyone can now send you gifts. You still choose whether to accept each one."
					: "Only players with your trade link can send you offers now."
			);
		},
	});
	return (
		<SettingRow
			description={
				error
					? "Couldn't load this setting. Reload the page to try again."
					: "Players can send you credits, gems or items without your trade link. A gift asks for nothing in return and you accept or decline each one. Offers that ask for something still need your link."
			}
			label="Let anyone send me gifts"
		>
			<Switch
				aria-label="Let anyone send me gifts"
				checked={data?.openGifts ?? false}
				disabled={!data || save.isPending}
				onCheckedChange={(openGifts) => save.mutate(openGifts)}
			/>
		</SettingRow>
	);
}

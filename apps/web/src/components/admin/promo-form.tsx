"use client";

import type { SitePromo } from "@hype/contracts/admin";
import { Switch } from "@hype/ui/components/switch";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "@/lib/api-client";
import { toast } from "@/lib/toast";
import { RenownPromoCard } from "./renown-promo-card";
import { errorMessage, formatDate, Section } from "./shared";

/**
 * The Renown cross-promotion switch on /admin/alerts: off by default; on shows
 * the fixed card (renown-promo.ts) after the alerts in the right column and
 * the corner pill, until each viewer closes it.
 */
export function RenownPromoForm({ initial }: { initial: SitePromo }) {
	const [promo, setPromo] = useState(initial);
	const save = useMutation({
		mutationFn: (enabled: boolean) =>
			api.put<SitePromo>(`/api/admin/promos/${initial.key}`, { enabled }),
		onError: (e) => toast.error(errorMessage(e)),
		onSuccess: (saved) => {
			setPromo(saved);
			toast.success(
				saved.enabled ? "Renown promo is on" : "Renown promo is off"
			);
		},
	});
	const switchId = "promo-renown";
	return (
		<Section
			actions={
				promo.updatedAt ? (
					<span className="text-muted-foreground text-xs">
						Last changed {formatDate(promo.updatedAt)}
					</span>
				) : null
			}
			description="Card for Renown, Titan's sister community for PvE (MvM). Shown after the alerts on every page while on. The wording is fixed in the site code."
			title="Renown promo"
		>
			<div className="space-y-4 rounded-lg bg-tint p-4">
				<div className="flex items-center justify-between gap-4">
					<div className="space-y-0.5">
						<label className="font-medium text-sm" htmlFor={switchId}>
							Show the Renown promo
						</label>
						<p className="text-muted-foreground text-xs">
							{promo.enabled
								? "On: shown to everyone who has not closed it."
								: "Off: hidden from everyone."}
						</p>
					</div>
					<Switch
						checked={promo.enabled}
						disabled={save.isPending}
						id={switchId}
						onCheckedChange={(enabled) => save.mutate(enabled)}
					/>
				</div>
				<RenownPromoCard className="max-w-80" />
			</div>
		</Section>
	);
}

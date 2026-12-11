"use client";

import type { AdminFeatureFlag } from "@hype/contracts/flag-registry";
import {
	FEATURE_FLAG_KEYS,
	FEATURE_FLAGS,
} from "@hype/contracts/flag-registry";
import { Badge } from "@hype/ui/components/badge";
import { Switch } from "@hype/ui/components/switch";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toastError } from "@/components/commerce/use-api-error";
import { SettingRow, SettingsCard } from "@/components/core/setting-controls";
import { QueryView } from "@/components/site/query-state";
import { RelativeTime } from "@/components/site/relative-time";
import { FLAGS_QUERY_KEY } from "@/hooks/use-flags";
import { api } from "@/lib/api-client";
import { toast } from "@/lib/toast";

const ADMIN_FLAGS_KEY = ["admin", "flags"] as const;

/** Layout only, never shown: every registered flag at its default. */
const SAMPLE_FLAGS: { items: AdminFeatureFlag[] } = {
	items: FEATURE_FLAG_KEYS.map((key) => ({
		default: FEATURE_FLAGS[key].default,
		description: FEATURE_FLAGS[key].description,
		enabled: FEATURE_FLAGS[key].default,
		key,
		updatedAt: null,
		updatedBy: null,
	})),
};

/**
 * Every registered feature flag with its description and a switch.
 * Reads `GET /api/admin/flags` and switches with
 * `PUT /api/admin/flags/:key { enabled }`.
 */
export function FlagsPanel() {
	const queryClient = useQueryClient();
	const { data, error, isPending, refetch } = useQuery({
		queryFn: () => api.get<{ items: AdminFeatureFlag[] }>("/api/admin/flags"),
		queryKey: ADMIN_FLAGS_KEY,
	});
	const save = useMutation({
		mutationFn: ({ key, enabled }: { key: string; enabled: boolean }) =>
			api.put<AdminFeatureFlag>(`/api/admin/flags/${encodeURIComponent(key)}`, {
				enabled,
			}),
		onError: (e) => toastError(e, "Could not switch the flag"),
		onSuccess: async (flag) => {
			queryClient.setQueryData<{ items: AdminFeatureFlag[] }>(
				ADMIN_FLAGS_KEY,
				(d) =>
					d && {
						items: d.items.map((f) => (f.key === flag.key ? flag : f)),
					}
			);
			toast.success(
				`${flag.key} is ${flag.enabled ? "on" : "off"}. Everyone sees it within a minute.`
			);
			await queryClient.invalidateQueries({ queryKey: FLAGS_QUERY_KEY });
		},
	});

	return (
		<SettingsCard
			description="Switching a flag off hides the feature for everyone: its pages answer not found and its links leave the menus."
			title="Feature flags"
		>
			<QueryView
				data={data}
				empty={<p className="text-muted-foreground text-sm">No flags.</p>}
				error={error}
				errorTitle="Could not load the feature flags"
				isEmpty={(value) => value.items.length === 0}
				label="Loading the feature flags"
				loading={isPending}
				onRetry={() => refetch()}
				sample={SAMPLE_FLAGS}
			>
				{({ items }) => (
					<div className="divide-y">
						{items.map((flag) => (
							<SettingRow
								badge={
									flag.enabled === flag.default ? null : (
										<Badge variant="outline">Changed</Badge>
									)
								}
								description={
									<>
										{flag.description} Default {flag.default ? "on" : "off"}.
										{flag.updatedAt ? (
											<>
												{" "}
												Last switched <RelativeTime date={flag.updatedAt} />.
											</>
										) : null}
									</>
								}
								key={flag.key}
								label={<code>{flag.key}</code>}
							>
								<Switch
									aria-label={`${flag.key} on`}
									checked={flag.enabled}
									disabled={save.isPending}
									onCheckedChange={(enabled) =>
										save.mutate({ enabled, key: flag.key })
									}
								/>
							</SettingRow>
						))}
					</div>
				)}
			</QueryView>
		</SettingsCard>
	);
}

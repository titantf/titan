"use client";

import {
	type AdminFeatureFlag,
	FEATURE_FLAG_KEYS,
	FEATURE_FLAGS,
} from "@hype/contracts/flag-registry";
import { Badge } from "@hype/ui/components/badge";
import { Switch } from "@hype/ui/components/switch";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { flagAnchor } from "@/components/admin/search/admin-search-index";
import { SettingRow, SettingsCard } from "@/components/core/setting-controls";
import { QueryView } from "@/components/site/query-state";
import { RelativeTime } from "@/components/site/relative-time";
import { FLAGS_QUERY_KEY } from "@/hooks/use-flags";
import { api } from "@/lib/api-client";
import { changeRows, instantView, useInstantSave } from "@/lib/instant-save";
import { toast } from "@/lib/toast";

const ADMIN_FLAGS_KEY = ["admin", "flags"] as const;

const nameOf = (key: AdminFeatureFlag["key"]) => FEATURE_FLAGS[key].name;

interface FlagList {
	items: AdminFeatureFlag[];
}

interface FlagSwitch {
	enabled: boolean;
	key: AdminFeatureFlag["key"];
}

const changeFlag = (
	list: FlagList,
	key: string,
	change: (flag: AdminFeatureFlag) => AdminFeatureFlag
) => changeRows<AdminFeatureFlag, FlagList>(list, (f) => f.key === key, change);

/** Layout only, never shown: every registered flag at its default. */
const SAMPLE_FLAGS: FlagList = {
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
		queryFn: () => api.get<FlagList>("/api/admin/flags"),
		queryKey: ADMIN_FLAGS_KEY,
	});
	const save = useInstantSave<FlagSwitch, AdminFeatureFlag>({
		failed: ({ key }) => `Could not switch ${nameOf(key)}`,
		onSaved: (flag) =>
			toast.success(
				`${nameOf(flag.key)} is ${flag.enabled ? "on" : "off"}. Everyone sees it within a minute.`
			),
		refresh: () => {
			queryClient.invalidateQueries({ queryKey: ADMIN_FLAGS_KEY });
			queryClient.invalidateQueries({ queryKey: FLAGS_QUERY_KEY });
		},
		save: ({ enabled, key }) =>
			api.put<AdminFeatureFlag>(`/api/admin/flags/${encodeURIComponent(key)}`, {
				enabled,
			}),
		scope: ADMIN_FLAGS_KEY,
		views: [
			instantView<FlagList, FlagSwitch, AdminFeatureFlag>({
				queryKey: ADMIN_FLAGS_KEY,
				saved: (list, { key }, flag) => changeFlag(list, key, () => flag),
				show: (list, { enabled, key }) =>
					changeFlag(list, key, (flag) => ({ ...flag, enabled })),
			}),
		],
	});

	return (
		<SettingsCard
			description="Switching one off hides it for players: its pages answer not found and its links leave the menus. A feature that staff can still try says so."
			title="Site features"
		>
			<QueryView
				data={data}
				empty={
					<p className="text-muted-foreground text-sm">
						No features to switch.
					</p>
				}
				error={error}
				errorTitle="Could not load the site features"
				isEmpty={(value) => value.items.length === 0}
				label="Loading the site features"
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
								id={flagAnchor(flag.key)}
								key={flag.key}
								label={nameOf(flag.key)}
							>
								<Switch
									aria-label={`${nameOf(flag.key)} on`}
									checked={flag.enabled}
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

"use client";

import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { Label } from "@hype/ui/components/label";
import {
	Tabs,
	TabsContent,
	TabsList,
	TabsTrigger,
} from "@hype/ui/components/tabs";
import { type FormEvent, useState } from "react";
import { DateField } from "@/components/core/date-field";
import { PictureField } from "@/components/core/picture-field";
import { PASS_ADMIN_PAGES, type PassAdminTab } from "@/config/admin-tab-pages";
import { usePageTab } from "@/hooks/use-page-tab";
import { api } from "@/lib/api-client";

import {
	type AdminOverview,
	BASE,
	EnabledSwitch,
	useAdminMutation,
} from "./admin-shared";
import { formatDateRange, passDates } from "./format";
import { PassRewards } from "./pass-rewards";
import { SeasonEndAdmin } from "./season-end-admin";
import { SeasonPlansAdmin } from "./season-plans-admin";
import { SeasonRewardsAdmin } from "./season-rewards-admin";
import { Section, SectionEmpty } from "./section";

const TABS = Object.keys(PASS_ADMIN_PAGES) as PassAdminTab[];

/** Start and end of a battle pass; nothing for one imported without dates. */
function CampaignDates({ end, start }: { end: string; start: string }) {
	const dates = formatDateRange(start, end);
	return dates ? (
		<p className="text-muted-foreground text-xs">{dates}</p>
	) : null;
}

function NewCampaignForm() {
	const [banner, setBanner] = useState("");
	const create = useAdminMutation(
		(body: Record<string, unknown>) => api.post(`${BASE}/campaigns`, body),
		"Battle pass created"
	);
	const onSubmit = (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		const form = new FormData(event.currentTarget);
		create.mutate({
			...passDates(
				String(form.get("startsAt") ?? ""),
				String(form.get("endsAt") ?? "")
			),
			banner,
			// It has no rewards yet, and a pass that runs takes the players' XP.
			enabled: false,
			name: String(form.get("name") ?? ""),
			slug: String(form.get("slug") ?? ""),
		});
	};
	return (
		<form className="grid gap-3 p-3 sm:grid-cols-2" onSubmit={onSubmit}>
			<div className="space-y-1">
				<Label htmlFor="bp-name">Name</Label>
				<Input id="bp-name" name="name" required />
			</div>
			<div className="space-y-1">
				<Label htmlFor="bp-slug">Slug</Label>
				<Input id="bp-slug" name="slug" pattern="[a-z0-9\-_]+" required />
			</div>
			<div className="space-y-1">
				<Label htmlFor="bp-start">First day (UTC)</Label>
				<DateField id="bp-start" kind="date" name="startsAt" required />
			</div>
			<div className="space-y-1">
				<Label htmlFor="bp-end">Last day (UTC)</Label>
				<DateField
					aria-describedby="bp-end-hint"
					id="bp-end"
					kind="date"
					name="endsAt"
					required
				/>
				<p className="text-muted-foreground text-xs" id="bp-end-hint">
					The whole last day counts. The pass ends at midnight UTC.
				</p>
			</div>
			<div className="space-y-1 sm:col-span-2">
				<Label htmlFor="bp-banner">Banner</Label>
				<PictureField
					id="bp-banner"
					onChange={setBanner}
					placeholder="https://… or /path"
					type="text"
					value={banner}
				/>
			</div>
			<div className="space-y-2 sm:col-span-2">
				<p className="text-muted-foreground text-xs">
					A new battle pass is off. You can switch it on once it has rewards.
				</p>
				<Button busy={create.isPending} size="sm" type="submit">
					Create battle pass
				</Button>
			</div>
		</form>
	);
}

/** Battle passes, and the settings, ends and rewards of the seasons. */
export function ProgressionAdmin({ data }: { data: AdminOverview }) {
	const [tab, select] = usePageTab(PASS_ADMIN_PAGES, "campaigns", "Admin");
	const toggleCampaign = useAdminMutation(
		({ id, enabled }: { id: string; enabled: boolean }) =>
			api.patch(`${BASE}/campaigns/${id}`, { enabled }),
		"Battle pass updated"
	);

	return (
		<Tabs onValueChange={(value) => select(value as PassAdminTab)} value={tab}>
			<TabsList variant="line">
				{TABS.map((key) => (
					<TabsTrigger key={key} value={key}>
						{PASS_ADMIN_PAGES[key].label}
					</TabsTrigger>
				))}
			</TabsList>
			<TabsContent className="space-y-3 pt-4" value="campaigns">
				<Section title="New battle pass">
					<NewCampaignForm />
				</Section>
				<Section title="Battle passes">
					{data.campaigns.length === 0 ? (
						<SectionEmpty>No battle passes.</SectionEmpty>
					) : (
						<ul className="divide-y">
							{data.campaigns.map((c) => (
								<li
									className="flex items-center justify-between gap-3 px-3 py-2.5"
									key={c.id}
								>
									<div>
										<p className="font-medium text-sm">
											{c.name}{" "}
											<span className="inline-block break-words font-mono text-muted-foreground text-xs">
												/{c.slug}
											</span>
										</p>
										<CampaignDates end={c.endsAt} start={c.startsAt} />
									</div>
									<div className="flex shrink-0 items-center gap-3">
										<PassRewards campaign={c} />
										<EnabledSwitch
											enabled={c.enabled}
											label={`${c.name} enabled`}
											onSwitch={(enabled) =>
												toggleCampaign.mutateAsync({ enabled, id: c.id })
											}
										/>
									</div>
								</li>
							))}
						</ul>
					)}
				</Section>
			</TabsContent>
			<TabsContent className="space-y-3 pt-4" value="seasons">
				<SeasonPlansAdmin />
				<SeasonEndAdmin />
				<SeasonRewardsAdmin />
			</TabsContent>
		</Tabs>
	);
}

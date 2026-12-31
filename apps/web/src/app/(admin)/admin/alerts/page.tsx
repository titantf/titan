import type { SiteAlerts } from "@hype/contracts/admin";
import type { Metadata } from "next";
import { AlertForm } from "@/components/admin/alert-form";
import { StaffPage } from "@/components/admin/kit/surface";
import { RenownPromoForm } from "@/components/admin/promo-form";
import { requireAdminAccess } from "@/components/admin/require-role";
import { AdminSettingsSearch } from "@/components/admin/search/admin-settings-search";
import { apiGetForPage } from "@/lib/api";

export const metadata: Metadata = { title: "Site alerts" };

/** Legacy alert.php / external/admin/alert.php. */
export default async function AdminAlertsPage() {
	await requireAdminAccess("siteAlerts", "/admin/alerts");
	const alerts = await apiGetForPage<SiteAlerts>("/api/admin/alerts");
	return (
		<StaffPage
			description="Saving an alert shows it again to everyone who dismissed the previous one."
			title="Site alerts"
		>
			<AdminSettingsSearch>
				<AlertForm
					description="Card at the top of the right column, and a corner pill on pages without one. Shown on every page."
					initial={alerts.global}
					title="Global alert"
				/>
				<AlertForm
					description="Second card in the right column of the home page."
					initial={alerts.home}
					title="Home alert"
				/>
				<RenownPromoForm initial={alerts.promos.renown} />
			</AdminSettingsSearch>
		</StaffPage>
	);
}

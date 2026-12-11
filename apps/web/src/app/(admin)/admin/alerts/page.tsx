import type { SiteAlerts } from "@hype/contracts/admin";
import type { Metadata } from "next";
import { AlertForm } from "@/components/admin/alert-form";
import { RenownPromoForm } from "@/components/admin/promo-form";
import { requireAdminRole } from "@/components/admin/require-role";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { apiGetForPage } from "@/lib/api";

export const metadata: Metadata = { title: "Alerts" };

/** Legacy alert.php / external/admin/alert.php. */
export default async function AdminAlertsPage() {
	await requireAdminRole("admin", "/admin/alerts");
	const alerts = await apiGetForPage<SiteAlerts>("/api/admin/alerts");
	return (
		<PageContainer className="max-w-5xl space-y-8">
			<PageHeader
				description="Saving an alert shows it again to everyone who dismissed the previous one."
				title="Alerts"
			/>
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
		</PageContainer>
	);
}

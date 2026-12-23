import type { InvoiceView } from "@hype/contracts/support";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageContainer } from "@/components/site/page-header";
import { SignInRequired } from "@/components/site/sign-in-required";
import { InvoiceDocument } from "@/components/support/invoice-document";
import { PrintOnLoad } from "@/components/support/print-on-load";
import { load } from "@/components/support/server-api";
import { NOINDEX } from "@/lib/seo";

export const metadata: Metadata = { ...NOINDEX, title: "Print Invoice" };

/** Printer-friendly invoice; covers the app shell and opens the print dialog. */
export default async function PrintInvoicePage({
	params,
}: {
	params: Promise<{ number: string }>;
}) {
	const n = Number.parseInt((await params).number, 10);
	if (!(n > 0)) {
		notFound();
	}
	const res = await load<InvoiceView>(`/api/support/startups/invoices/${n}`);
	if (!res.ok) {
		if (res.fullSignIn) {
			return (
				<PageContainer>
					<SignInRequired description="Sign in with Steam to view this invoice." />
				</PageContainer>
			);
		}
		notFound();
	}
	return (
		// `light`: the sheet is always white, so use the light tokens even in
		// dark mode (muted text would otherwise be dark-theme grey on white).
		<div className="light fixed inset-0 z-50 overflow-auto bg-white p-8 text-black">
			<div className="mx-auto max-w-3xl">
				<InvoiceDocument view={res.data} />
			</div>
			<PrintOnLoad />
		</div>
	);
}

// Shapes of the exchange dashboard API (/api/commerce/wallets, /ledger,
// /profit, /gift-setting, /exchange/metal): the single source is
// `@hype/contracts` (shared with the server). Types only, so no zod reaches
// the client bundle.
export type {
	AdminCoupon,
	CouponState,
	GiftAccess,
	GiftSetting,
	MetalCreditPackage,
	MetalDesk,
	MetalOrder,
	MetalQueueRow,
} from "@hype/contracts/exchange-hub";
export type {
	LedgerChart,
	LedgerChartDay,
	LedgerCurrency,
	LedgerGroup,
	LedgerItem,
	ProfitCurrency,
	ProfitGroupLine,
	ProfitRange,
	ProfitReport,
	WalletCurrency,
	WalletsOverview,
	WalletView,
} from "@hype/contracts/ledger";
export type { CursorPage } from "@hype/contracts/pagination";

// The Azure machines the titan game servers run on: what the Play page's
// server cost card prices (titantf/titan#954, ./cost-sync.ts).
//
// Infra edits this list when a machine is added, resized, moved to another
// region or removed: the cost follows on the next daily read (and at each
// deploy). `region` is the Azure region name (`az vm show --query location`),
// `size` the VM size (`hardwareProfile.vmSize`), `disk` the OS disk's type
// (`sku.name`) and size in GB (`diskSizeGB`). A game server is put on the
// machine whose public address its own address points at.
//
// Machines of other projects in the same resource group (renown-game-1) are
// not listed: their cost is not titan's.
//
// Closed, not deleted (titantf/titan#1565, 23 Dec 2026): titan-mm-us-1
// (eastus, Standard_D2as_v7, 64 GB StandardSSD_LRS) and titan-mvm-us-1
// (eastus, Standard_D4as_v7, 40 GB StandardSSD_LRS). Both are deallocated in
// Azure and hidden in the server registry. How to bring one back:
// game/server/CLOSED-SERVERS.md.

export interface GameMachine {
	disk: { gb: number; sku: string };
	/** Azure name of the virtual machine. */
	name: string;
	/** Public addresses of the machine: how game servers are matched to it. */
	publicIps: string[];
	/** Azure region name ("eastasia", "malaysiawest"). */
	region: string;
	/** Azure VM size ("Standard_D4as_v5"). */
	size: string;
}

/**
 * The country of each Azure region a game machine may run in: the flag and
 * place name on the cost card. A server's own `countryId` is a short label
 * staff pick ("VA" for Virginia reads as Vatican City), so the machine's
 * region wins. A region missing here falls back to that label: add a line
 * when Infra moves a machine to a new region.
 */
const REGION_COUNTRY: Readonly<Record<string, string>> = {
	australiaeast: "AU",
	centralus: "US",
	eastasia: "HK",
	eastus: "US",
	eastus2: "US",
	francecentral: "FR",
	germanywestcentral: "DE",
	japaneast: "JP",
	koreacentral: "KR",
	malaysiawest: "MY",
	northeurope: "IE",
	southcentralus: "US",
	southeastasia: "SG",
	uksouth: "GB",
	westeurope: "NL",
	westus: "US",
	westus2: "US",
	westus3: "US",
};

/** "eastus" → "US"; an unknown or empty region → "". */
export function regionCountry(region: string | null | undefined): string {
	return REGION_COUNTRY[(region ?? "").trim().toLowerCase()] ?? "";
}

/** Read from Azure on 21 Dec 2026 (resource group ryu-gameserver-sea). */
export const GAME_MACHINES: readonly GameMachine[] = [
	{
		disk: { gb: 64, sku: "StandardSSD_LRS" },
		name: "titan-test-1-my",
		publicIps: ["85.211.254.66"],
		region: "malaysiawest",
		size: "Standard_D2as_v5",
	},
	// Freak Fortress, since 2 Jan 2027 (titantf/titan#7057).
	{
		disk: { gb: 64, sku: "StandardSSD_LRS" },
		name: "titan-ff2-1-my",
		publicIps: ["85.211.255.111"],
		region: "malaysiawest",
		size: "Standard_D2as_v5",
	},
	{
		disk: { gb: 64, sku: "StandardSSD_LRS" },
		name: "titan-mvm-1-my",
		publicIps: ["172.197.202.151"],
		region: "malaysiawest",
		size: "Standard_D4as_v5",
	},
	{
		disk: { gb: 40, sku: "StandardSSD_LRS" },
		name: "titan-mvm-2-my",
		publicIps: ["172.197.202.150"],
		region: "malaysiawest",
		size: "Standard_D4as_v5",
	},
	{
		disk: { gb: 64, sku: "StandardSSD_LRS" },
		name: "titan-mm-eu-1",
		publicIps: ["51.116.171.204"],
		region: "germanywestcentral",
		size: "Standard_D2s_v7",
	},
	{
		disk: { gb: 64, sku: "StandardSSD_LRS" },
		name: "titan-mvm-eu-1",
		publicIps: ["20.52.168.95"],
		region: "germanywestcentral",
		size: "Standard_D4s_v7",
	},
];

// Hand picks of the map stills backfill (titantf/titan#969), like Renown's
// tools/map-stills.json: for a map whose automatic choice shows a logo, text
// or a wave chart, or picks the wrong Workshop item. Keys are lower-case BSP
// names. A value is (rules.ts `parsePick`):
// - a number: that screenshot of the map's Workshop page (1 is the first)
// - "workshop:<id>" or "workshop:<id>#<n>": that Workshop item (and screenshot)
// - "wiki:<file>": that picture of the TF2 Wiki (.jpg or .png)
// - "capture": titan's own in-game capture, scripts/game/mapshot/covers/<map>.webp
//   (the mapshot rig, #803), for maps with no Workshop or Wiki picture
// - "gamebanana:<mod>#<file>": that screenshot of the map's GameBanana page
// - a list of "gamebanana:" picks: all of them, the first one is the cover. The
//   Machine Attacks maps have two, so an episode's pack and its Hard pack show
//   different views (#1557).
// - "skip": no scraped picture (staff upload one instead)
// Renown's other picks (its own background pictures, "render") have no
// counterpart here: the 3D render is parked.

import type { PickValue } from "./rules";

export const STILL_PICKS: Readonly<Record<string, PickValue>> = {
	mvm_airdrop_rc3: "capture",
	mvm_citytower: "capture",
	mvm_decooooooooooooooy_vs: "capture",
	mvm_dragons_peak_a7: "capture",
	mvm_hellgate: "capture",
	mvm_isolation_rc3: "wiki:Mvm_isolation_rc1_01.jpg",
	mvm_lotofdamage: "capture",
	mvm_ma_ep10_3_v4: [
		"gamebanana:347594#61d15f8ead9d5.jpg",
		"gamebanana:347594#61d15f8d30ea4.jpg",
	],
	mvm_ma_ep10b_3_v3: [
		"gamebanana:347594#61d15faa52027.jpg",
		"gamebanana:347594#61d15faa278b6.jpg",
	],
	mvm_ma_ep11_3_v5: [
		"gamebanana:347595#61d16064ef352.jpg",
		"gamebanana:347595#61d16063e7620.jpg",
	],
	mvm_ma_ep12_3_v6: [
		"gamebanana:347597#61d160fab7cb1.jpg",
		"gamebanana:347597#61d160f9b441d.jpg",
	],
	mvm_ma_ep12b1_3_v3: [
		"gamebanana:347597#61d16109c0d4b.jpg",
		"gamebanana:347597#61d161095a66a.jpg",
	],
	mvm_ma_ep12b2_3_v3: [
		"gamebanana:347597#61d1612dc06ba.jpg",
		"gamebanana:347597#61d1612e98376.jpg",
	],
	mvm_ma_ep12b3_3_v3: [
		"gamebanana:347597#61d1613dad057.jpg",
		"gamebanana:347597#61d1613dd36d1.jpg",
	],
	mvm_ma_ep13_3_v3: [
		"gamebanana:347599#61d1621eec81f.jpg",
		"gamebanana:347599#61d1621e7fdbc.jpg",
	],
	mvm_ma_ep14_3_v5: [
		"gamebanana:347602#61d1634e180ba.jpg",
		"gamebanana:347602#61d1634f4203a.jpg",
	],
	mvm_ma_ep15_3_v5a: [
		"gamebanana:347603#61d1649fb3ad1.jpg",
		"gamebanana:347603#61d164a03fdcd.jpg",
	],
	mvm_ma_ep16_3_v4: [
		"gamebanana:375929#638dadd15a50a.jpg",
		"gamebanana:375929#6275e4155f976.jpg",
	],
	mvm_ma_ep16b_3_v6: [
		"gamebanana:375929#638dadd19d4ad.jpg",
		"gamebanana:375929#638dadd1697e3.jpg",
	],
	mvm_ma_ep1_3_v4: [
		"gamebanana:342972#61b73458c1b5f.jpg",
		"gamebanana:342972#61b73458e5334.jpg",
	],
	mvm_ma_ep2_3_v4: [
		"gamebanana:343167#61b8638da07fc.jpg",
		"gamebanana:343167#61b8638e26035.jpg",
	],
	mvm_ma_ep3_3_v5: [
		"gamebanana:343361#61e2d4c72d8cf.jpg",
		"gamebanana:343361#61e2d4c5f38cc.jpg",
	],
	mvm_ma_ep4_3_v5: [
		"gamebanana:343799#61bc75492bcc3.jpg",
		"gamebanana:343799#61bc7549b7f88.jpg",
	],
	mvm_ma_ep5_3_v7: [
		"gamebanana:347589#61d15b3ac0bd6.jpg",
		"gamebanana:347589#61d15b395f576.jpg",
	],
	mvm_ma_ep6_3_v4: [
		"gamebanana:347590#61d15c402fd9b.jpg",
		"gamebanana:347590#61d15c40cfd17.jpg",
	],
	mvm_ma_ep7_3_v3: [
		"gamebanana:347591#61d15ce83c16f.jpg",
		"gamebanana:347591#61d15ce3bbf4c.jpg",
	],
	mvm_ma_ep8_3_v4: [
		"gamebanana:347592#61d15d91c33cb.jpg",
		"gamebanana:347592#61d15d91bf5d2.jpg",
	],
	mvm_ma_ep9_3_v4: [
		"gamebanana:347593#61d15f1c6673a.jpg",
		"gamebanana:347593#61d15f1be15dc.jpg",
	],
	mvm_origins: "capture",
	mvm_roughneck: "capture",
	mvm_sanctum_fortress_a5: "capture",
	mvm_stratosphere_a2: "capture",
	mvm_superdespacito2turbo: "capture",
	mvm_teien_rc6: "capture",
	mvm_temple_of_mann_v2: "capture",
	mvm_trainnco_final: "capture",
	mvm_vindemine_a2: "capture",
	mvm_warehouse_v2_03_d: "capture",
};

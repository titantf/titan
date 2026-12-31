// Hand picks of the map stills backfill (titantf/titan#969), like Renown's
// tools/map-stills.json: for a map whose automatic choice shows a logo, text
// or a wave chart, or picks the wrong Workshop item. Keys are lower-case BSP
// names. A value is (rules.ts `parsePick`):
// - a number: that screenshot of the map's Workshop page (1 is the first), also
//   when it is 4:3 or small and the automatic choice passes it over (#5305)
// - "preview": the title picture of the map's Workshop item, for a page without
//   any screenshot (#5305)
// - "workshop:<id>" or "workshop:<id>#<n>": that Workshop item (and screenshot)
// - "wiki:<file>": that picture of the TF2 Wiki (.jpg or .png)
// - "capture": titan's own in-game capture, scripts/game/mapshot/covers/<map>.webp
//   (the mapshot rig, #803), for maps with no Workshop or Wiki picture
// - "gamebanana:<mod>#<file>": that screenshot of the map's GameBanana page
//   With "@<width>x<height>+<left>+<top>" at the end only that part of it, to
//   cut off a pop-up or a warning at the edge (#5232).
// - a list of "gamebanana:" picks: all of them, the first one is the cover. The
//   Machine Attacks maps have two, so an episode's pack and its Hard pack show
//   different views (#1557).
// - "skip": no scraped picture (staff upload one instead)
// A picture named here is the map's cover, also when the map has drawn stills
// (#5232); only a picture staff uploaded comes before it.
// Renown's other picks (its own background pictures, "render") have no
// counterpart here: the 3D render is parked.

import type { PickValue } from "./rules";

export const STILL_PICKS: Readonly<Record<string, PickValue>> = {
	ctf_convoy_v2: 1,
	dr_outrun_v1c: 3,
	mvm_30wave_of_the_dead: [
		"gamebanana:74397#50656a0ab8918.jpg",
		"gamebanana:74397#506569ff13a5e.jpg",
	],
	mvm_5gorge_cp: [
		"gamebanana:74398#576503fc92a92.jpg",
		"gamebanana:74398#5765040307326.jpg",
	],
	mvm_adventure_of_30wave_ep1: [
		"gamebanana:74354#58bbc810a8875.jpg",
		"gamebanana:74354#58bbc80d8dd3a.jpg",
		"gamebanana:74354#58bbc80b45313.jpg",
	],
	mvm_adventure_of_30wave_ep2: [
		"gamebanana:74355#58bd623116384.jpg",
		"gamebanana:74355#58bd62312bfe7.jpg",
		"gamebanana:74355#58bd6225a2aac.jpg",
	],
	mvm_adventure_of_30wave_ep3: [
		"gamebanana:74353#58c526d0b8de8.jpg",
		"gamebanana:74353#58c526cf97f34.jpg",
		"gamebanana:74353#58c526c85b699.jpg",
	],
	mvm_adventure_of_30wave_ep4: [
		"gamebanana:74356#58d4bf1e8bacf.jpg",
		"gamebanana:74356#58d4bf0e277b0.jpg",
		"gamebanana:74356#58d4bf1f28af0.jpg",
	],
	mvm_adventure_of_30wave_ep5: [
		"gamebanana:74357#58db85693cd4d.jpg",
		"gamebanana:74357#58db85696c1b6.jpg",
		"gamebanana:74357#58db856178970.jpg",
	],
	mvm_aeon_a16: "capture",
	mvm_airdrop_rc3: "capture",
	mvm_citytower: "capture",
	mvm_coaltownxma: [
		"gamebanana:74405#5836432d6ad26.jpg",
		"gamebanana:74405#5836432cebb28.jpg",
		"gamebanana:74405#5836432dbf7b3.jpg",
	],
	mvm_damway: "workshop:1812067494#3",
	mvm_decooooooooooooooy_vs: "capture",
	mvm_decoyxma: "gamebanana:74414#56dc9c7f6c083.jpg",
	mvm_desert_fort: [
		"gamebanana:74416#5175769599638.jpg@1650x928+0+52",
		"gamebanana:74416#51757696e1717.jpg",
	],
	mvm_dragons_peak_a7: "capture",
	mvm_hellgate: "capture",
	mvm_highrise: "capture",
	mvm_isolation_rc3: "wiki:Mvm_isolation_rc1_01.jpg",
	mvm_killing_fortress2: [
		"gamebanana:74429#53c29f6ee430e.jpg",
		"gamebanana:74429#53c29f971cae1.jpg",
	],
	mvm_lainos_rc17: "workshop:3554508804",
	mvm_lainoween_rc1: "workshop:3594429113",
	mvm_lastresort: "workshop:3557315654#7",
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
	mvm_mannworksxma: [
		"gamebanana:74440#56e69eb722b89.jpg",
		"gamebanana:74440#56e69ebb64b50.jpg",
		"gamebanana:74440#56e69eb89f5f4.jpg",
	],
	mvm_moonworks: "workshop:3804034257",
	mvm_nightport: "workshop:2814738912#3",
	mvm_origins: "capture",
	mvm_roboscape: [
		"gamebanana:74446#5a2c84183ad08.jpg",
		"gamebanana:74446#5a2c82f365da4.jpg",
	],
	mvm_rottenburg_night: [
		"gamebanana:74460#5af6c46e69ff9.jpg",
		"gamebanana:74460#5af6c46e4524e.jpg",
	],
	mvm_rottenburgrainy: "wiki:Rottenburg.png",
	mvm_roughneck: "capture",
	mvm_sanctum_fortress_a5: "capture",
	mvm_snowwharf_b1: "workshop:3540045735#6",
	mvm_stratosphere_a2: "capture",
	mvm_superdespacito2turbo: "capture",
	mvm_teien_rc6: "capture",
	mvm_temple_of_mann_v2: "capture",
	mvm_trainnco_final: "capture",
	mvm_vindemine_a2: "capture",
	mvm_warehouse_v2_03_d: "capture",
	pd_bitconnect_a5: 1,
	pl_rainbowride_b7e: "preview",
	steamboat_race_v5e: 3,
	szf_turtle_attack_v13: 2,
};

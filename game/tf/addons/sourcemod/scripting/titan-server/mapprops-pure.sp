// titan-server: the lists of mapprops.sp (titantf/titan#3709), tested by tests/test-titan-server-mapprops.sp.
// The files that a map does not pack are in mapfiles-pure.sp.

/** Map, Hammer id of the prop, and the model it gets instead ("" takes the prop out). */
static const char MAPPROPS_LIST[][][] =
{
	{ "slender_midas_v5", "1005147", "" },
	{ "slender_badwater_basin_wip", "4129671", "" },
	{ "slender_fright_yard_b1f", "793919", "models/props_well_event/pumpkin_01.mdl" },
};

/**
 * Map, a model that props name and nobody has, the game's own one ("" takes those props out) and its size (#4696).
 * The rocks of Desert Fort are the game's rock at three times its size.
 */
static const char MAPPROPS_MODELS[][][] =
{
	{ "mvm_desert_fort", "models/rocks/rock007scale3.mdl", "models/props_mining/rock007.mdl", "3" },
	{ "mvm_hangtown_v1_3", "models/props_movies/sniper_mug/sniper_mug.mdl", "models/props_powerhouse/powerhouse_mug.mdl", "1" },
	{ "mvm_hangtown_v1_3", "models/props_movies/oldgeezer/oldgeezer.mdl", "", "" },
	{ "mvm_decoyinvasion", "models/props_facemovie/gun_bracket/gun_bracket.mdl", "", "" },
	{ "mvm_wizardry", "models/player/items/all_class/xms_soldier_beard.mdl", "", "" },
	{ "mvm_winter_b5", "models/custom/player/gaben/pyro.mdl", "", "" },
	{ "slender_krusty_krab_b1", "spongebob/flower1.vmt", "", "" },
	{ "slender_krusty_krab_b1", "spongebob/flower2.vmt", "", "" },
	{ "slender_krusty_krab_b1", "spongebob/flower3.vmt", "", "" },
	{ "slender_krusty_krab_b1", "spongebob/flower4.vmt", "", "" },
	{ "slender_krusty_krab_b1", "spongebob/flower5.vmt", "", "" },
	{ "slender_krusty_krab_b1", "spongebob/flower6.vmt", "", "" },
	{ "slender_krusty_krab_b1", "spongebob/flower7.vmt", "", "" },
	{ "zm_goneship", "models/props_construction/screwdriver_01.mdl", "", "" },
	{ "zm_nomercy", "models/weapons/c_models/c_pistol.mdl", "models/weapons/c_models/c_pistol/c_pistol.mdl", "1" },
	{ "szf_cityhunter_b3_jugfix2", "models/weapons/c_models/c_pistol.mdl", "models/weapons/c_models/c_pistol/c_pistol.mdl", "1" },
	{ "trade_center_b1", "models/player/items/all_class/all_domination_2009.mdl", "models/player/items/all_class/all_domination_2009_demo.mdl", "" },
	{ "trade_center_b1", "models/player/items/all_class/all_domination.mdl", "models/player/items/all_class/all_domination_demo.mdl", "" },
	{ "trade_center_b1", "models/player/items/all_class/wikicap.mdl", "models/player/items/all_class/wikicap_demo.mdl", "" },
	{ "trade_center_b1", "models/player/items/all_class/world_traveller.mdl", "models/player/items/all_class/world_traveller_demo.mdl", "" },
	{ "trade_center_b1", "models/player/items/all_class/voodoojuju_hat.mdl", "models/player/items/all_class/voodoojuju_hat_demo.mdl", "" },
	{ "trade_center_b1", "models/player/items/all_class/treasure_hat_01.mdl", "models/player/items/all_class/treasure_hat_01_demo.mdl", "" },
	{ "trade_center_b1", "models/player/items/all_class/treasure_hat_02.mdl", "models/player/items/all_class/treasure_hat_02_demo.mdl", "" },
	{ "trade_center_b1", "models/player/items/all_class/skull.mdl", "models/player/items/all_class/skull_demo.mdl", "" },
	{ "trade_center_b1", "models/player/items/all_class/headsplitter.mdl", "models/player/items/all_class/headsplitter_demo.mdl", "" },
	{ "trade_center_b1", "models/player/items/all_class/parasite_hat.mdl", "models/player/items/all_class/parasite_hat_demo.mdl", "" },
	{ "trade_center_b1", "models/player/items/all_class/oh_xmas_tree.mdl", "models/player/items/all_class/oh_xmas_tree_demo.mdl", "" },
	{ "trade_center_b1", "models/player/items/all_class/pumkin_hat.mdl", "models/player/items/all_class/pumpkin_hat_demo.mdl", "" },
	{ "trade_center_b1", "models/player/items/all_class/treasure_hat_oct.mdl", "models/player/items/demo/treasure_hat_oct.mdl", "" },
	{ "trade_center_b1", "models/player/items/soldier/dappertopper.mdl", "models/workshop/player/items/all_class/dappertopper/dappertopper_soldier.mdl", "" },
	{ "trade_center_b1", "models/player/items/demo/inquisitor.mdl", "models/workshop/player/items/demo/inquisitor/inquisitor.mdl", "" },
	{ "trade_stardust", "models/player/items/scout/bonk_mask.mdl", "models/workshop/player/items/scout/bonk_mask/bonk_mask.mdl", "" },
	{ "trade_stardust", "models/player/items/soldier/fwk_soldier_cowboyhat.mdl", "models/workshop/player/items/all_class/fwk_cowboyhat/fwk_cowboyhat_soldier.mdl", "" },
	{ "trade_stardust", "models/workshop/player/items/soldier/jul13_soldier_fedora/jul13_soldier_fedora.mdl", "models/workshop/player/items/all_class/jul13_fedora/jul13_fedora_soldier.mdl", "" },
	{ "drudtown_028", "models/workshop/player/items/sniper/riflemans_rallycap/riflemans_rallycap.mdl", "models/workshop/player/items/all_class/riflemans_rallycap/riflemans_rallycap_sniper.mdl", "" },
	{ "ach_villains_city_winter_v3", "models/player/items/all_class/xms_heavy_beard.mdl", "models/workshop/player/items/all_class/xms_beard/xms_beard_heavy.mdl", "" },
	{ "chill_cabin_final", "models/props_eotl/painting01.mdl", "", "" },
	{ "pkmn_goldenrodcity_b3", "models/custom/weapons/rebelscurse/c_wrench_v2.mdl", "models/weapons/c_models/c_wrench/c_wrench.mdl", "" },
	{ "cp_orange_z7", "models/player/items/pyro/pyro_halloween_gasmask.mdl", "models/workshop/player/items/pyro/pyro_halloween_gasmask/pyro_halloween_gasmask.mdl", "" },
	{ "cp_orange_z7", "models/player/items/all_class/witchhat_pyro.mdl", "models/workshop/player/items/all_class/witchhat/witchhat_pyro.mdl", "" },
	{ "arena_yunshu_rc1", "models/player/items/all_class/hm_disguisehat_sniper.mdl", "models/workshop_partner/player/items/all_class/hm_disguisehat/hm_disguisehat_sniper.mdl", "" },
	{ "ph_cliffface_b1", "models/weapons/w_models/w_flamethrower.mdl", "models/weapons/c_models/c_flamethrower/c_flamethrower.mdl", "" },
	{ "ph_manor_event_a1", "models/player/items/all_class/pumkin_hat.mdl", "models/player/items/all_class/pumpkin_hat_demo.mdl", "" },
	{ "ph_trainset_a3", "models/props_movies/sniper_mug/sniper_mug.mdl", "models/props_powerhouse/powerhouse_mug.mdl", "" },
	{ "dr_dangerzone_fin4l", "models/dangerzone/penis.mdl", "", "" },
	{ "ba_jail_hopjb_b4", "models/weapons/c_models/c_pep_pistol/c_pep_pistol_3rd.mdl", "models/weapons/c_models/c_pep_pistol/c_pep_pistol.mdl", "" },
	{ "trade_krustykrab", "spongebob/flower1.vmt", "", "" },
	{ "trade_krustykrab", "spongebob/flower2.vmt", "", "" },
	{ "trade_krustykrab", "spongebob/flower3.vmt", "", "" },
	{ "trade_krustykrab", "spongebob/flower4.vmt", "", "" },
	{ "trade_krustykrab", "spongebob/flower5.vmt", "", "" },
	{ "trade_krustykrab", "spongebob/flower6.vmt", "", "" },
	{ "trade_krustykrab", "spongebob/flower7.vmt", "", "" },
	{ "trade_frantic_factory_v4a", "franticfactory/2637cb2b.vmt", "", "" },
	{ "trade_frantic_factory_v4a", "franticfactory/sprite_fire_01.vmt", "", "" },
	{ "trade_mmm_v1", "mmm/sprites/flower_01.vmt", "", "" },
	{ "trade_mmm_v1", "mmm/sprites/flower_02.vmt", "", "" },
	{ "trade_mmm_v1", "mmm/sprites/flower_03.vmt", "", "" },
	{ "trade_mmm_v1", "mmm/sprites/flower_04.vmt", "", "" },
	{ "trade_mmm_v1", "mmm/sprites/flower_05.vmt", "", "" },
	{ "trade_mmm_v1", "mmm/sprites/grass_01.vmt", "", "" },
	{ "trade_mmm_v1", "mmm/sprites/grass_02.vmt", "", "" },
	{ "trade_mmm_v1", "mmm/sprites/grass_03.vmt", "", "" },
	{ "trade_mmm_v1", "mmm/eyes_01.vmt", "", "" },
	{ "trade_mmm_v1", "mmm/detail_01.vmt", "", "" },
	{ "trade_mmm_v1", "mmm/detail_02.vmt", "", "" },
	{ "trade_mmm_v1", "mmm/detail_03.vmt", "", "" },
	{ "trade_mmm_v1", "mmm/detail_04.vmt", "", "" },
};

/** Map, the model that its ammo and health packs ask for and nobody has, and the game's own one (#3887). */
static const char MAPPROPS_PICKUPS[][][] =
{
	{ "vsh_polar_express_public", "models/items/ammopack_small_c.mdl", "models/items/ammopack_small.mdl" },
	{ "vsh_polar_express_public", "models/items/ammopack_medium_c.mdl", "models/items/ammopack_medium.mdl" },
	{ "vsh_polar_express_public", "models/items/ammopack_large_c.mdl", "models/items/ammopack_large.mdl" },
	{ "vsh_polar_express_public", "models/items/healthkit_small_c.mdl", "models/items/medkit_small.mdl" },
	{ "vsh_polar_express_public", "models/items/medkit_medium_c.mdl", "models/items/medkit_medium.mdl" },
	{ "vsh_hakurei_shrine_v3", "models/items/plate_steak.mdl", "models/items/plate.mdl" },
	{ "zm_boatescape_xy", "models/items/ammopblu_medium.mdl", "models/items/ammopack_medium.mdl" },
	{ "zm_boatescape_xy", "models/items/ammopblu_large.mdl", "models/items/ammopack_large.mdl" },
	{ "zm_boatescape_xy", "models/items/medblu_medium.mdl", "models/items/medkit_medium.mdl" },
	{ "zm_boatescape_xy", "models/items/medred_large.mdl", "models/items/medkit_large.mdl" },
	{ "drudtown_028", "models/items/plate_steak.mdl", "models/items/plate.mdl" },
	{ "trade_mmm_v1", "models/mmm/objects/egg.mdl", "models/items/ammopack_small.mdl" },
	{ "trade_minecraftworld_a7", "models/minecraft/bread.mdl", "models/items/minecraft/bread.mdl" },
	{ "trade_minecraftworld_a7", "models/minecraft/gold.mdl", "models/items/minecraft/gold.mdl" },
	{ "trade_minecraftworld_a7", "models/minecraft/apple.mdl", "models/items/minecraft/apple.mdl" },
	{ "trade_minecraftworld_a7", "models/minecraft/meat.mdl", "models/items/minecraft/meat.mdl" },
	{ "trade_minecraftworld_a7", "models/minecraft/iron.mdl", "models/items/minecraft/iron.mdl" },
	{ "trade_minecraftworld_a7", "models/minecraft/diamond.mdl", "models/items/minecraft/diamond.mdl" },
};

/** Map, and a picture on its walls that nobody has: it goes, else players see a purple square (#5370). */
static const char MAPPROPS_DECALS[][][] =
{
	{ "slender_zombie_mall_a2_demonhamster", "decals/offwllvent" },
	{ "slender_zombie_mall_a2_demonhamster", "decals/miloutlet001" },
	{ "slender_zombie_mall_a2_demonhamster", "decals/parkingw" },
	{ "slender_zombie_mall_a2_demonhamster", "decals/parkingn" },
	{ "szf_atrium_a10_rsfix2", "signs/fireextinguisher01" },
	{ "zom_floating_city_v1", "decals/decalgraffiti050a_cs" },
	{ "cp_orange_plaza", "tfcustoms/whitewolfx" },
	{ "cp_orange_plaza_titan_v2e", "tfcustoms/whitewolfx" },
	{ "cp_orange_x_7", "tfcustoms/whitewolfx" },
	{ "cp_orange_x3_8cp", "tfcustoms/whitewolfx" },
	{ "cp_orange_z7", "tfcustoms/whitewolfx" },
	{ "trade_plaza_ox3_b4_fixed", "tfcustoms/whitewolfx" },
	{ "tfdb_miningaway", "map signature/mc map signature" },
	{ "dr_hallway_final", "mytextures/pandabrand" },
	{ "trade_krustykrab", "spongebob/decals/help" },
};

/** Map, and the sky it means: its own setting names one that does not exist (#4200). */
static const char MAPPROPS_SKIES[][][] =
{
	{ "slender_egyptmansion_a3", "sky_nightfall_01" },
	{ "zom_indoor", "sky_day01_05" },
};

/**
 * Map, a point that its teleporters send players to and that it does not have, where it goes, and the way players look
 * there: "slender_atomics_b5" gets the exit of its arena at a spawn point of its waiting area (#4344).
 */
static const char MAPPROPS_POINTS[][][] =
{
	{ "slender_atomics_b5", "minigames_exit_tp", "496 -256 40", "0 180 0" },
};

/** Whether a list of entities has this map at all, so that other maps are not searched. */
bool MapProps_Listed(const char[] map)
{
	for (int i = 0; i < sizeof(MAPPROPS_LIST); i++)
	{
		if (StrEqual(map, MAPPROPS_LIST[i][0], false))
		{
			return true;
		}
	}
	for (int i = 0; i < sizeof(MAPPROPS_MODELS); i++)
	{
		if (StrEqual(map, MAPPROPS_MODELS[i][0], false))
		{
			return true;
		}
	}
	for (int i = 0; i < sizeof(MAPPROPS_PICKUPS); i++)
	{
		if (StrEqual(map, MAPPROPS_PICKUPS[i][0], false))
		{
			return true;
		}
	}
	for (int i = 0; i < sizeof(MAPPROPS_DECALS); i++)
	{
		if (StrEqual(map, MAPPROPS_DECALS[i][0], false))
		{
			return true;
		}
	}
	char sky[64], name[64], origin[64], angles[64];
	int at = 0;
	return MapProps_Sky(map, sky, sizeof(sky))
		|| MapProps_NextPoint(map, at, name, sizeof(name), origin, sizeof(origin), angles, sizeof(angles));
}

/** The next point that this map lacks, from `at` on; `at` then points behind it. */
bool MapProps_NextPoint(const char[] map, int &at, char[] name, int nameLen, char[] origin, int originLen, char[] angles, int anglesLen)
{
	while (at < sizeof(MAPPROPS_POINTS))
	{
		int i = at++;
		if (StrEqual(map, MAPPROPS_POINTS[i][0], false))
		{
			strcopy(name, nameLen, MAPPROPS_POINTS[i][1]);
			strcopy(origin, originLen, MAPPROPS_POINTS[i][2]);
			strcopy(angles, anglesLen, MAPPROPS_POINTS[i][3]);
			return true;
		}
	}
	return false;
}

/** True for a map whose own sky does not exist; `sky` is the one it gets. */
bool MapProps_Sky(const char[] map, char[] sky, int maxlen)
{
	for (int i = 0; i < sizeof(MAPPROPS_SKIES); i++)
	{
		if (StrEqual(map, MAPPROPS_SKIES[i][0], false))
		{
			strcopy(sky, maxlen, MAPPROPS_SKIES[i][1]);
			return true;
		}
	}
	return false;
}

/** True for a prop whose model is missing; `model` is the one it gets, or "" when it goes. */
bool MapProps_Find(const char[] map, const char[] hammerId, char[] model, int maxlen)
{
	for (int i = 0; i < sizeof(MAPPROPS_LIST); i++)
	{
		if (StrEqual(map, MAPPROPS_LIST[i][0], false) && StrEqual(hammerId, MAPPROPS_LIST[i][1]))
		{
			strcopy(model, maxlen, MAPPROPS_LIST[i][2]);
			return true;
		}
	}
	return false;
}

/** True for a prop that names a model nobody has; `model` is the one it names, then the one it gets, or "" when it goes. */
bool MapProps_Model(const char[] map, char[] model, int maxlen, char[] scale, int scaleLen)
{
	for (int i = 0; i < sizeof(MAPPROPS_MODELS); i++)
	{
		if (StrEqual(map, MAPPROPS_MODELS[i][0], false) && StrEqual(model, MAPPROPS_MODELS[i][1], false))
		{
			strcopy(model, maxlen, MAPPROPS_MODELS[i][2]);
			strcopy(scale, scaleLen, MAPPROPS_MODELS[i][3]);
			return true;
		}
	}
	return false;
}

/** True for a picture on a wall that nobody has. */
bool MapProps_Decal(const char[] map, const char[] texture)
{
	for (int i = 0; i < sizeof(MAPPROPS_DECALS); i++)
	{
		if (StrEqual(map, MAPPROPS_DECALS[i][0], false) && StrEqual(texture, MAPPROPS_DECALS[i][1], false))
		{
			return true;
		}
	}
	return false;
}

/** True for an ammo or health pack whose model is missing; `model` is the one that it asks for, then the one it gets. */
bool MapProps_Pickup(const char[] map, char[] model, int maxlen)
{
	for (int i = 0; i < sizeof(MAPPROPS_PICKUPS); i++)
	{
		if (StrEqual(map, MAPPROPS_PICKUPS[i][0], false) && StrEqual(model, MAPPROPS_PICKUPS[i][1], false))
		{
			strcopy(model, maxlen, MAPPROPS_PICKUPS[i][2]);
			return true;
		}
	}
	return false;
}

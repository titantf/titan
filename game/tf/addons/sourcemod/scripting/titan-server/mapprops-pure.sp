// titan-server: the lists of mapprops.sp (titantf/titan#3709), tested by tests/test-titan-server-mapprops.sp.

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
};

/** Map, and the sky it means: its own setting names one that does not exist (#4200). */
static const char MAPPROPS_SKIES[][][] =
{
	{ "slender_egyptmansion_a3", "sky_nightfall_01" },
};

/**
 * Map, a point that its teleporters send players to and that it does not have, where it goes, and the way players look
 * there: "slender_atomics_b5" gets the exit of its arena at a spawn point of its waiting area (#4344).
 */
static const char MAPPROPS_POINTS[][][] =
{
	{ "slender_atomics_b5", "minigames_exit_tp", "496 -256 40", "0 180 0" },
};

/** Map, and a file that it names and does not pack. They are on FastDL only: the server itself does not need them. */
static const char MAPPROPS_FILES[][][] =
{
	{ "slender_turbine_lz_b6b_fix1", "materials/freak_fortress_2/alicedoll/pink.vmt" },
	{ "slender_assault_final", "materials/freak_fortress_2/alicedoll/pink.vmt" },
	{ "slender_turbine_lz_b6b_fix1", "materials/models/props_gameplay/ammo_box1_locker.vmt" },
	{ "slender_turbine_lz_b6b_fix1", "materials/models/props_gameplay/medkit_locker.vmt" },
	{ "slender_turbine_lz_b6b_fix1", "materials/models/props_gameplay/ammo_box2_locker.vmt" },
	{ "slender_assault_final", "materials/models/props_gameplay/ammo_box1_locker.vmt" },
	{ "slender_assault_final", "materials/models/props_gameplay/medkit_locker.vmt" },
	{ "slender_assault_final", "materials/models/props_gameplay/ammo_box2_locker.vmt" },
	{ "slender_assault_final", "materials/models/painkiller_76/sf2/jofre_problem/monika/face_misc.vmt" },
	{ "slender_parish_b2b", "materials/models/props_highway/greygrid.vmt" },
	{ "slender_skyhigh_vshfit_a1", "materials/concrete/concrete_floor_10.vmt" },
	{ "slender_fiveroundsatfreddys_b5", "materials/models/i6nis/bonnie/freddy_skeleton.vmt" },
	{ "slender_containmentbreach_v2a", "materials/effects/invulnfx_red.vmt" },
	{ "vsh_horyuji_v1", "materials/etude/hyane2.vtf" },
	{ "vsh_horyuji_v1", "materials/etude/hyane3.vtf" },
	{ "vsh_horyuji_v1", "materials/etude/yanefinal.vtf" },
	{ "vsh_arakawa_b1a", "models/props_maritime/lighthouse02_skybox/lighthouse_002_skybox.vvd" },
	{ "vsh_arakawa_b1a", "models/props_maritime/lighthouse02_skybox/lighthouse_002_skybox.dx90.vtx" },
	{ "vsh_2fortdesk_v8", "materials/models/max/7e6a3457.vmt" },
	{ "vsh_polar_express_public", "materials/custom/wastestain003.vmt" },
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

/** The next file that players need on this map, from `at` on; `at` then points behind it. */
bool MapProps_NextFile(const char[] map, int &at, char[] path, int maxlen)
{
	while (at < sizeof(MAPPROPS_FILES))
	{
		int i = at++;
		if (StrEqual(map, MAPPROPS_FILES[i][0], false))
		{
			strcopy(path, maxlen, MAPPROPS_FILES[i][1]);
			return true;
		}
	}
	return false;
}

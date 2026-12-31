// Tests of titan-server/mapprops-pure.sp and mapfiles-pure.sp (#3709, #3887, #4200, #4344, #4696, #5377, #5378, #5401, #5402, #5403): which props, pickups, skies and points of a map change, and which files players get.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>

#include "harness.sp"
#include "../titan-server/mapprops-pure.sp"
#include "../titan-server/mapfiles-pure.sp"

public Plugin myinfo =
{
	name = "Titan tests: titan-server map props",
	author = "Titan",
	description = "SourceMod tests of titan-server/mapprops-pure.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-server-mapprops");
	Tests_Run("MapProps_Find takes a prop out or gives it a model", Test_Find);
	Tests_Run("MapProps_Find leaves other props and maps", Test_Other);
	Tests_Run("MapProps_Model swaps or drops a model nobody has", Test_Model);
	Tests_Run("MapProps_Decal knows the pictures nobody has", Test_Decal);
	Tests_Run("MapProps_Pickup gives a pack the game's model", Test_Pickup);
	Tests_Run("MapProps_Sky names the sky a map means", Test_Sky);
	Tests_Run("MapProps_NextPoint gives a teleporter its way out", Test_Points);
	Tests_Run("MapProps_NextFile names every file of the map once", Test_Files);
	Tests_End();
}

void Test_Find()
{
	char model[PLATFORM_MAX_PATH] = "x";
	AssertTrue("listed map", MapProps_Listed("slender_midas_v5"));
	AssertTrue("goes", MapProps_Find("slender_midas_v5", "1005147", model, sizeof(model)));
	AssertTrue("no model", model[0] == '\0');
	AssertTrue("stays", MapProps_Find("slender_fright_yard_b1f", "793919", model, sizeof(model)));
	AssertTrue("the packed pumpkin", StrEqual(model, "models/props_well_event/pumpkin_01.mdl"));
}

void Test_Other()
{
	char model[PLATFORM_MAX_PATH];
	AssertFalse("another prop", MapProps_Find("slender_midas_v5", "793919", model, sizeof(model)));
	AssertFalse("another map", MapProps_Find("slender_forest", "1005147", model, sizeof(model)));
	AssertFalse("not listed", MapProps_Listed("slender_forest"));
}

void Test_Model()
{
	char model[PLATFORM_MAX_PATH] = "models/rocks/rock007scale3.mdl", scale[8];
	AssertTrue("listed map", MapProps_Listed("mvm_desert_fort"));
	AssertFalse("another map", MapProps_Model("mvm_wizardry", model, sizeof(model), scale, sizeof(scale)));
	AssertTrue("missing rock", MapProps_Model("mvm_desert_fort", model, sizeof(model), scale, sizeof(scale)));
	AssertTrue("the game's rock", StrEqual(model, "models/props_mining/rock007.mdl"));
	AssertTrue("three times its size", StrEqual(scale, "3"));
	AssertFalse("a model that is there", MapProps_Model("mvm_desert_fort", model, sizeof(model), scale, sizeof(scale)));
	strcopy(model, sizeof(model), "models/custom/player/gaben/pyro.mdl");
	AssertTrue("missing figure", MapProps_Model("mvm_winter_b5", model, sizeof(model), scale, sizeof(scale)));
	AssertTrue("goes", model[0] == '\0' && scale[0] == '\0');
	strcopy(model, sizeof(model), "models/weapons/c_models/c_pistol.mdl");
	AssertTrue("zombie map", MapProps_Listed("zm_nomercy"));
	AssertTrue("missing pistol", MapProps_Model("zm_nomercy", model, sizeof(model), scale, sizeof(scale)));
	AssertTrue("the game's pistol", StrEqual(model, "models/weapons/c_models/c_pistol/c_pistol.mdl"));
	strcopy(model, sizeof(model), "models/player/items/all_class/pumkin_hat.mdl");
	AssertTrue("renamed hat", MapProps_Model("trade_center_b1", model, sizeof(model), scale, sizeof(scale)));
	AssertTrue("its name now", StrEqual(model, "models/player/items/all_class/pumpkin_hat_demo.mdl"));
	AssertTrue("keeps its size", scale[0] == '\0');
}

void Test_Decal()
{
	char model[PLATFORM_MAX_PATH] = "spongebob/flower7.vmt", scale[8];
	AssertTrue("listed map", MapProps_Listed("slender_zombie_mall_a2_demonhamster"));
	AssertTrue("missing picture", MapProps_Decal("slender_zombie_mall_a2_demonhamster", "decals/parkingw"));
	AssertFalse("a picture that is there", MapProps_Decal("slender_zombie_mall_a2_demonhamster", "decals/decalstain001a"));
	AssertTrue("zombie map", MapProps_Decal("zom_floating_city_v1", "decals/decalgraffiti050a_cs"));
	AssertTrue("orange map", MapProps_Decal("cp_orange_x3_8cp", "tfcustoms/whitewolfx"));
	AssertFalse("another map", MapProps_Decal("slender_forest", "decals/parkingw"));
	AssertTrue("missing sprite", MapProps_Model("slender_krusty_krab_b1", model, sizeof(model), scale, sizeof(scale)));
	AssertTrue("sprite goes", model[0] == '\0');
}

void Test_Pickup()
{
	char model[PLATFORM_MAX_PATH] = "models/items/medkit_medium_c.mdl";
	AssertTrue("listed map", MapProps_Listed("vsh_polar_express_public"));
	AssertFalse("another map", MapProps_Pickup("vsh_track", model, sizeof(model)));
	AssertTrue("missing model", MapProps_Pickup("vsh_polar_express_public", model, sizeof(model)));
	AssertTrue("the game's model", StrEqual(model, "models/items/medkit_medium.mdl"));
	AssertFalse("a model that is there", MapProps_Pickup("vsh_polar_express_public", model, sizeof(model)));
	strcopy(model, sizeof(model), "models/items/medred_large.mdl");
	AssertTrue("coloured pack", MapProps_Pickup("zm_boatescape_xy", model, sizeof(model)));
	AssertTrue("the plain one", StrEqual(model, "models/items/medkit_large.mdl"));
	strcopy(model, sizeof(model), "models/minecraft/bread.mdl");
	AssertTrue("bread", MapProps_Pickup("trade_minecraftworld_a7", model, sizeof(model)));
	AssertTrue("the bread players get", StrEqual(model, "models/items/minecraft/bread.mdl"));
}

void Test_Sky()
{
	char sky[64];
	AssertTrue("listed map", MapProps_Listed("slender_egyptmansion_a3"));
	AssertTrue("wrong sky", MapProps_Sky("slender_egyptmansion_a3", sky, sizeof(sky)));
	AssertTrue("the game's sky", StrEqual(sky, "sky_nightfall_01"));
	AssertTrue("indoor", MapProps_Sky("zom_indoor", sky, sizeof(sky)));
	AssertTrue("a day sky", StrEqual(sky, "sky_day01_05"));
	AssertFalse("another map", MapProps_Sky("slender_forest", sky, sizeof(sky)));
}

void Test_Points()
{
	char name[64], origin[64], angles[64];
	int at = 0;
	AssertTrue("listed map", MapProps_Listed("slender_atomics_b5"));
	AssertTrue("a point", MapProps_NextPoint("slender_atomics_b5", at, name, sizeof(name), origin, sizeof(origin), angles, sizeof(angles)));
	AssertTrue("the arena's exit", StrEqual(name, "minigames_exit_tp"));
	AssertTrue("in the waiting area", StrEqual(origin, "496 -256 40"));
	AssertFalse("only one", MapProps_NextPoint("slender_atomics_b5", at, name, sizeof(name), origin, sizeof(origin), angles, sizeof(angles)));
	at = 0;
	AssertFalse("another map", MapProps_NextPoint("slender_forest", at, name, sizeof(name), origin, sizeof(origin), angles, sizeof(angles)));
}

int CountFiles(const char[] map)
{
	char path[PLATFORM_MAX_PATH];
	int at = 0, count = 0;
	while (MapProps_NextFile(map, at, path, sizeof(path)))
	{
		count++;
	}
	return count;
}

void Test_Files()
{
	AssertTrue("turbine", CountFiles("slender_turbine_lz_b6b_fix1") == 4);
	AssertTrue("assault", CountFiles("slender_assault_final") == 5);
	AssertTrue("containment breach", CountFiles("slender_containmentbreach_v2a") == 1);
	AssertTrue("horyuji", CountFiles("vsh_horyuji_v1") == 3);
	AssertTrue("atomics", CountFiles("slender_atomics_b5") == 1);
	AssertTrue("toy fort", CountFiles("slender_toy_fort_b3_fix1") == 2);
	AssertTrue("goneship", CountFiles("zm_goneship") == 153);
	AssertTrue("lego plaza", CountFiles("szf_legoplaza_alpha4") == 9);
	AssertTrue("boat escape", CountFiles("zm_boatescape_xy") == 3);
	AssertTrue("chill cabin", CountFiles("chill_cabin_final") == 34);
	AssertTrue("playstation", CountFiles("dr_playstation") == 26);
	AssertTrue("minecraft world", CountFiles("trade_minecraftworld_a7") == 27);
	AssertTrue("midas", CountFiles("slender_midas_v5") == 0);
}

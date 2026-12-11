// Constants and shared state of titan-supply (legacy titan/loot/supply/variable.sp).

#define LOOTING_DISTANCE 2.5
#define LOOTING_DISTANCE_SUPPLY_DROP 15.0

#define LOOTING_TIME_ITEMDROP 4.0
#define LOOTING_TIME_FRAGMENT 3.0
#define LOOTING_TIME_SUPPLYCHEST 5.0
#define LOOTING_TIME_ODDITY 0.5

#define MINPLAYERS_SPECIALSPAWN 6
#define DESPAWNTIME_SUPPLYFAUCET 300
#define DESPAWNTIME_SUPPLYDROP 300
#define DESPAWNTIME_SUPPLYCHEST 180.0
#define DESPAWNTIME_SUPPLYDROPLOOT 60.0

#define HEALTH_SUPPLY_DROP 7000
#define HEALTH_VAULT 50000

#define SOUND_BEEP "player/cyoa_pda_beep8.wav"
#define SOUND_EXPLODE "misc/doomsday_missile_explosion.wav"

#define MDL_BADGEDROP "models/vgui/12v12_badge.mdl"
#define MDL_XPDROP "models/props_halloween/hwn_flask_vial.mdl"
#define MDL_CRUMPKIN "models/props_halloween/pumpkin_loot.mdl"
#define MDL_GOLD "models/props_mining/ingot001.mdl"
#define MDL_VAULT "models/props_island/small_yeti_container01.mdl"
#define MDLSIZE_VAULT "1.2"

#define SUPPLY_RARITY_MYTHIC "FFD700"

/** Loot source of a floor pickup (economy.loot `source`). */
#define SOURCE_DEATH 0
#define SOURCE_SUPPLYDROP 1
#define SOURCE_SUPPLYCHEST 2
#define SOURCE_VAULT 3
#define SOURCE_FAUCET 4
#define SOURCE_DROP 5
#define SOURCE_TIMER 6
#define SOURCE_COUNT 7

char g_sSourceNames[SOURCE_COUNT][] =
{
	"death",
	"supplyDrop",
	"supplyChest",
	"vault",
	"faucet",
	"drop",
	"timer"
};

/** Holidays that change models (legacy g_bIsEventActive). */
#define HOLIDAY_NONE 0
#define HOLIDAY_APRILFOOLS 1
#define HOLIDAY_BIRTHDAY 2
#define HOLIDAY_HALLOWEEN 3
#define HOLIDAY_CHRISTMAS 4
#define HOLIDAY_COUNT 5

// Supply drop / chest models and scales per holiday (index = HOLIDAY_*).
char g_sSupplyDropModel[HOLIDAY_COUNT][] =
{
	"models/props_island/mannco_case_small.mdl",
	"models/props_lakeside_event/bomb_temp.mdl",
	"models/items/medkit_large_bday.mdl",
	"models/props_halloween/jackolantern_01.mdl",
	"models/props_foliage/tree_pine_huge_snow.mdl"
};
char g_sSupplyDropScale[HOLIDAY_COUNT][] = { "2.0", "2.2", "2.0", "3.0", "0.5" };
float g_flSupplyDropOffset[HOLIDAY_COUNT] = { 19.0, 75.0, -9.0, 0.0, 1.0 };
float g_flSupplyDropInnerOffset[HOLIDAY_COUNT] = { 20.0, 70.0, -10.0, 0.0, 0.0 };

char g_sSupplyChestModel[HOLIDAY_COUNT][] =
{
	"models/props_island/mannco_case_large.mdl",
	"models/props_lakeside_event/bomb_temp.mdl",
	"models/items/medkit_medium_bday.mdl",
	"models/props_manor/coffin_01.mdl",
	"models/items/tf_gift.mdl"
};
char g_sSupplyChestScale[HOLIDAY_COUNT][] = { "1.0", "1.3", "2.0", "1.0", "2.5" };

char g_sGemModels[][] =
{
	"models/workshop/player/items/all_class/robotarm_iron/robotarm_iron_gem.mdl",
	"models/workshop/player/items/all_class/robotarm_bronze/robotarm_bronze_gem.mdl",
	"models/workshop/player/items/all_class/robotarm_silver/robotarm_silver_gem.mdl",
	"models/workshop/player/items/all_class/robotarm_gold/robotarm_gold_gem.mdl",
	"models/workshop/player/items/all_class/robotarm_platinum/robotarm_platinum_gem.mdl",
	"models/workshop/player/items/all_class/robotarm_donator_rainbow/robotarm_donator_rainbow_gem.mdl",
	"models/workshop/player/items/all_class/robotarm_donator/robotarm_donator_gem.mdl"
};
char g_sGemHolidayModel[HOLIDAY_COUNT][] =
{
	"",
	"models/props_lakeside_event/bomb_temp.mdl",
	"models/items/medkit_small_bday.mdl",
	"models/props_halloween/jackolantern_01.mdl",
	"models/items/tf_gift.mdl"
};
char g_sGemHolidayScale[HOLIDAY_COUNT][] = { "2.0", "1.0", "1.5", "1.0", "1.0" };

char g_sLootModels[][] =
{
	"models/effects/bday_gib01.mdl",
	"models/effects/bday_gib02.mdl",
	"models/effects/bday_gib03.mdl",
	"models/effects/bday_gib04.mdl"
};
char g_sLootHalloweenModels[][] =
{
	"models/props_manor/gravestone_01.mdl",
	"models/props_manor/gravestone_02.mdl",
	"models/props_manor/gravestone_03.mdl",
	"models/props_manor/gravestone_04.mdl",
	"models/props_manor/gravestone_05.mdl",
	"models/props_manor/gravestone_06.mdl",
	"models/props_manor/gravestone_07.mdl",
	"models/props_manor/gravestone_08.mdl"
};
#define MDL_LOOT_APRILFOOLS "models/props_2fort/cow001_reference.mdl"

char g_sItemDropModels[][] =
{
	"models/props_junk/cardboard_box001a.mdl",
	"models/props_junk/cardboard_box001b.mdl",
	"models/props_junk/cardboard_box002a.mdl",
	"models/props_junk/cardboard_box002b.mdl",
	"models/props_junk/cardboard_box003a.mdl",
	"models/props_junk/cardboard_box003b.mdl",
	"models/props_junk/cardboard_box004a.mdl",
	"models/props_manor/cardboard_box_set_01.mdl",
	"models/props_manor/cardboard_box_set_02.mdl",
	"models/props_farm/box_cluster01.mdl",
	"models/props_farm/box_cluster02.mdl",
	"models/props_farm/box_cluster03.mdl",
	"models/props_forest/milk_crate.mdl",
	"models/props_soho/bottlecrate001.mdl",
	"models/items/357ammobox.mdl",
	"models/items/boxbuckshot.mdl",
	"models/items/boxmrounds.mdl",
	"models/items/boxsrounds.mdl"
};

// Faucet tiers (mirrors FAUCET_TIERS of the contract; the server rolls the tier).
#define FAUCET_TIER_COUNT 8
char g_sFaucetModel[FAUCET_TIER_COUNT][] =
{
	"models/props_halloween/flask_tube.mdl",
	"models/props_halloween/flask_erlenmeyer.mdl",
	"models/props_halloween/flask_florence.mdl",
	"models/props_halloween/flask_vial.mdl",
	"models/props_halloween/flask_tub.mdl",
	"models/props_halloween/flask_bottle.mdl",
	"models/passtime/flasks/flask_bottle_red.mdl",
	"models/passtime/flasks/flask_bottle_yellow.mdl"
};
char g_sFaucetScale[FAUCET_TIER_COUNT][] = { "20.0", "20.0", "20.0", "20.0", "20.0", "15.0", "15.0", "15.0" };
float g_flFaucetOffset[FAUCET_TIER_COUNT] = { 150.0, 120.0, 175.0, 170.0, 125.0, 267.0, 267.0, 267.0 };
float g_flFaucetLootTime[FAUCET_TIER_COUNT] = { 7.5, 9.0, 11.0, 13.0, 15.0, 20.0, 25.0, 30.0 };

char g_sOddityModels[][] =
{
	"models/player/items/demo/mighty_pirate.mdl",
	"models/workshop/weapons/c_models/c_invasion_bat/c_invasion_bat.mdl",
	"models/weapons/c_models/c_tw_eagle/c_tw_eagle.mdl",
	"models/props_forest/bird.mdl",
	"models/player/items/scout/yeti_hardhat.mdl",
	"models/props_gameplay/tape_wrap.mdl",
	"models/props_gameplay/foot_spray_can01.mdl",
	"models/props_gameplay/pill_bottle01.mdl",
	"models/props_gameplay/barbell.mdl",
	"models/props_gameplay/bottle001.mdl",
	"models/props_gameplay/orange_cone001.mdl",
	"models/props_granary/grain_sack.mdl",
	"models/props_2fort/fire_extinguisher.mdl",
	"models/props_2fort/lantern001.mdl",
	"models/props_2fort/lunchbag.mdl",
	"models/props_2fort/metalbucket001.mdl",
	"models/props_2fort/tire001.mdl",
	"models/props_farm/oilcan01.mdl",
	"models/props_farm/oilcan01b.mdl",
	"models/props_farm/oilcan02.mdl",
	"models/props_farm/paint_can001.mdl",
	"models/props_farm/paint_can002.mdl",
	"models/props_manor/bookpile_01.mdl",
	"models/props_manor/table_01.mdl",
	"models/props_manor/table_03.mdl",
	"models/props_sunshine/cafe_table001.mdl",
	"models/props_sunshine/cafe_chair001.mdl",
	"models/props_medieval/blacksmith_hammer.mdl",
	"models/props_mining/ingot001.mdl",
	"models/props_mvm/mvm_human_skull_collide.mdl",
	"models/props_sunshine/bell001.mdl",
	"models/props_swamp/trophy_bass.mdl",
	"models/props_2fort/mop_and_bucket.mdl",
	"models/player/items/soldier/soldier_officer.mdl"
};

// ---- library flags ----
bool g_bApi;
bool g_bLaw;
bool g_bEconomy;
bool g_bIdle;
bool g_bHud;

ConVar g_cvForceHoliday;
ConVar g_cvServerType;

// ---- looting state (per client) ----
int g_iPickupItem[MAXPLAYERS + 1] = { INVALID_ENT_REFERENCE, ... };
float g_flPickupTime[MAXPLAYERS + 1];
int g_iLastButtons[MAXPLAYERS + 1];
bool g_bViewingDrop[MAXPLAYERS + 1];
bool g_bInSpawn[MAXPLAYERS + 1];
bool g_bThirdPerson[MAXPLAYERS + 1];
ArrayList g_hOddityPicked[MAXPLAYERS + 1];
Handle g_hPickupHud;

// ---- per-entity state (index → value; parents as entity references) ----
int g_iOutline[TITAN_ENTITY_SLOTS];
int g_iLootSource[TITAN_ENTITY_SLOTS];
int g_iSupplyDropParent[TITAN_ENTITY_SLOTS] = { INVALID_ENT_REFERENCE, ... };
int g_iVaultParent[TITAN_ENTITY_SLOTS] = { INVALID_ENT_REFERENCE, ... };
int g_iSupplyChestParent[TITAN_ENTITY_SLOTS] = { INVALID_ENT_REFERENCE, ... };
int g_iSupplyFaucetParent[TITAN_ENTITY_SLOTS] = { INVALID_ENT_REFERENCE, ... };
int g_iSupplyDropTimeleft[TITAN_ENTITY_SLOTS];

// ---- saved spawn positions (refreshed every 30–40 s from random players) ----
float g_flPosSupplyDrop[3];
float g_flPosVault[3];
float g_flPosSupplyChest[3][3];
float g_flPosItemDrop[3][3];
float g_flPosFaucet[3];
float g_flPosOddity[7][3];

void Globals_Init()
{
	g_cvForceHoliday = CreateConVar("titan_supply_force_holiday", "0",
		"Force the loot holiday theme: 0 = by date, 1 = none, 2 = April Fools, 3 = birthday, 4 = Halloween, 5 = Christmas.",
		_, true, 0.0, true, 5.0);
	AutoExecConfig(true, "titan-supply");
	g_hPickupHud = CreateHudSynchronizer();
	for (int i = 1; i <= MaxClients; i++)
	{
		g_hOddityPicked[i] = new ArrayList();
	}
}

void Supply_SourceName(int source, char[] out, int maxlen)
{
	strcopy(out, maxlen, g_sSourceNames[source >= 0 && source < SOURCE_COUNT ? source : SOURCE_DEATH]);
}

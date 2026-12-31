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
#define DESPAWNTIME_CONTAINER 600.0

// Supply drop spots (#1042): each drop picks a fresh spot this far from the last few.
#define SUPPLYDROP_RECENT 4
#define SUPPLYDROP_APART 1024.0
#define SUPPLYDROP_CANDIDATES 8    // fresh spots asked from the finder per try
#define SUPPLYDROP_PATIENT_TRIES 4 // 15 s tries before the farthest spot is good enough
#define SUPPLYDROP_WAIT_LEAST 600.0 // seconds at the normal rate between two drops of a very short map
#define BOOSTDROP_PATIENT_TRIES 6    // 10 s tries of a boost level's drop before the farthest spot is good enough
#define SPOTS_FAR 999999.0

#define HEALTH_SUPPLY_DROP 7000
#define HEALTH_VAULT 50000

#define SOUND_BEEP "player/cyoa_pda_beep8.wav"
#define SOUND_EXPLODE "misc/doomsday_missile_explosion.wav"

#define MDL_BADGEDROP "models/vgui/12v12_badge.mdl"
#define MDL_XPDROP "models/props_halloween/hwn_flask_vial.mdl"
#define MDL_CRUMPKIN "models/props_halloween/pumpkin_loot.mdl"
#define MDL_GOLD "models/props_mining/ingot001.mdl"

#define SUPPLY_RARITY_MYTHIC "FFD700"

/** Loot source of a floor pickup (economy.loot `source`). */
#define SOURCE_DEATH 0
#define SOURCE_SUPPLYDROP 1
#define SOURCE_SUPPLYCHEST 2
#define SOURCE_VAULT 3
#define SOURCE_FAUCET 4
#define SOURCE_DROP 5
#define SOURCE_TIMER 6
#define SOURCE_PINATA 7 // 1 gem or 200 XP a piece, from the Piñata's fixed total (#1770)
#define SOURCE_TRASHBAG 8
#define SOURCE_CARDBOARDBOX 9
#define SOURCE_COUNT 10

char g_sSourceNames[SOURCE_COUNT][] =
{
	"death",
	"supplyDrop",
	"supplyChest",
	"vault",
	"faucet",
	"drop",
	"timer",
	"pinata",
	"trashBag",
	"cardboardBox"
};

/**
 * What every Piñata spills (#1770): always the same, never rolled. Same numbers
 * as packages/contracts/src/pinata.ts, which the shop shows: change both together.
 */
#define PINATA_GEMS 8
#define PINATA_GOLD 3
#define PINATA_BADGES 6

/** Holidays that change models (legacy g_bIsEventActive). */
#define HOLIDAY_NONE 0
#define HOLIDAY_APRILFOOLS 1
#define HOLIDAY_BIRTHDAY 2
#define HOLIDAY_HALLOWEEN 3
#define HOLIDAY_CHRISTMAS 4
#define HOLIDAY_COUNT 5

// Supply props (#925). Source does not scale a model's physics hull with
// modelscale, so no supply prop collides through its scaled model: a native-size
// invisible carrier (MDL_SUPPLY_CARRIER) falls, lands and stays upright, and the
// visible model on it gets solid boxes that follow its shape. Players walk into
// them and shoot them.
//
// One row per model: model, modelscale, shape. A new model needs nothing else.
// The shape is the solid parts of the model at scale 1, in model space, split
// with ";". A part is one of:
//   6 numbers  a box: min x, y, z, then max x, y, z
//   3 numbers  a round layer around the model's axis: radius, bottom, top
//   5 numbers  a round layer around another axis: radius, bottom, top, x, y
// A round layer becomes two crossed boxes, near an octagon. The numbers are
// measured on the model's own mesh; game/tests/supply-shape.sh spawns every row
// on a server and compares its boxes with the mesh.
#define SUPPLY_PARTS 16          // boxes per model at most (a round layer is two)
#define SUPPLY_ROUND_LONG 0.95   // half sides of the crossed boxes of a round layer × its radius
#define SUPPLY_ROUND_SHORT 0.6

enum struct SupplyModel
{
	char model[PLATFORM_MAX_PATH];
	char scale[8];
	float mins[3];                 // bounds of all parts
	float maxs[3];
	int count;                     // boxes in `parts`
	float parts[SUPPLY_PARTS * 6]; // per box: mins, then maxs, at scale 1
	float lootTime;                // seconds to break it with [RELOAD] (faucets only)
}

/** The native-size physics carrier under every supply prop: a gift box, 20.6 × 20.6 × 21.2 units, that fits inside every supply shape. */
#define MDL_SUPPLY_CARRIER "models/items/tf_gift.mdl"
#define MDL_SUPPLY_COFFIN_ALT "models/props_manor/coffin_02.mdl" // Halloween chest variant, same size as coffin_01 (its row)
#define MDL_SUPPLY_EMPTY "models/empty.mdl" // nothing to see; players' games need a model to collide with a shot box
#define SUPPLY_CARRIER_BOTTOM -0.3
#define SUPPLY_CARRIER_HALF 10.3
#define SUPPLY_CARRIER_HEIGHT 21.2

// Supply drops (index = HOLIDAY_*).
SupplyModel g_SupplyDrop[HOLIDAY_COUNT];
// Supply chests (index = HOLIDAY_*). Halloween also picks coffin_02, which has the shape of coffin_01.
SupplyModel g_SupplyChest[HOLIDAY_COUNT];
// Holiday gems (index = HOLIDAY_*; HOLIDAY_NONE picks one of g_sGemModels). A gem is a pickup, not solid: a player takes it by touching the bounds of its shape.
SupplyModel g_GemHoliday[HOLIDAY_COUNT];
// The vault (admin spawn, no holiday model).
SupplyModel g_Vault;

// Searchable containers (containers.sp, #339, #179), index = CONTAINER_*.
#define CONTAINER_TRASHBAG 0
#define CONTAINER_CARDBOARDBOX 1
#define CONTAINER_COUNT 2
SupplyModel g_Container[CONTAINER_COUNT];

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
// Faucets (index = tier), rows in Supply_Tables.
SupplyModel g_Faucet[FAUCET_TIER_COUNT];

// Shapes of models that more than one row uses.
#define SHAPE_BOMB "7.09 -16.1 -12.7; 11.7 -12.7 -9.3; 15.5 -9.3 9.8; 10.5 9.8 14.6; 4.28 14.6 18 0.2 0.2; 1.74 18 25 0.3 1"
#define SHAPE_PUMPKIN "19.9 -0.1 4 2.2 0; 25 4 28.5 1 0; 22.1 28.5 32.2 1 -0.3; 18.4 32.2 36.2 2.5 -0.3; 11.6 36.2 40.2 3.8 0.9; -5 -1.5 40.2 8 10 44.3; -3.5 -1.3 44.3 8.4 4.2 48.4"
#define SHAPE_GIFT "-9.1 -8.8 -0.1 9 8.9 17; -9.8 -2.4 17 9.8 2.4 20.7; -5.5 2.4 17 4 9 19"
#define SHAPE_BOTTLE "2.96 -18.1 -4.7; 2.59 -4.7 -3.7; 1.73 -3.7 -2.8; 0.92 -2.8 -1.4; 1.11 -1.4 4.1"

static void Supply_Row(SupplyModel row, const char[] model, const char[] scale, const char[] shape, float lootTime = 0.0)
{
	strcopy(row.model, sizeof(row.model), model);
	strcopy(row.scale, sizeof(row.scale), scale);
	row.lootTime = lootTime;
	row.count = 0;
	char part[96];
	int at, next;
	while (shape[at] != '\0' && (next = SplitString(shape[at], ";", part, sizeof(part))) != -1)
	{
		Supply_Part(row, part);
		at += next;
	}
	if (shape[at] != '\0')
	{
		Supply_Part(row, shape[at]);
	}
}

/** Add one part of a shape to a row: a box, or a round layer as two crossed boxes. */
static void Supply_Part(SupplyModel row, const char[] part)
{
	float n[6];
	int count, at, len;
	while (count < sizeof(n) && (len = StringToFloatEx(part[at], n[count])) > 0)
	{
		at += len;
		count++;
	}
	if (count == 6)
	{
		Supply_AddBox(row, n[0], n[1], n[2], n[3], n[4], n[5]);
	}
	else if (count == 3 || count == 5)
	{
		float a = n[0] * SUPPLY_ROUND_LONG, b = n[0] * SUPPLY_ROUND_SHORT; // n[3], n[4]: the axis, 0 0 when not given
		Supply_AddBox(row, n[3] - a, n[4] - b, n[1], n[3] + a, n[4] + b, n[2]);
		Supply_AddBox(row, n[3] - b, n[4] - a, n[1], n[3] + b, n[4] + a, n[2]);
	}
	else
	{
		LogError("%s: shape part \"%s\" has %d numbers, not 3, 5 or 6", row.model, part, count);
	}
}

static void Supply_AddBox(SupplyModel row, float minX, float minY, float minZ, float maxX, float maxY, float maxZ)
{
	if (row.count >= SUPPLY_PARTS)
	{
		LogError("%s: more than %d boxes", row.model, SUPPLY_PARTS);
		return;
	}
	float mins[3], maxs[3];
	mins[0] = minX;
	mins[1] = minY;
	mins[2] = minZ;
	maxs[0] = maxX;
	maxs[1] = maxY;
	maxs[2] = maxZ;
	int at = row.count * 6;
	for (int k = 0; k < 3; k++)
	{
		row.parts[at + k] = mins[k];
		row.parts[at + 3 + k] = maxs[k];
		row.mins[k] = row.count == 0 || mins[k] < row.mins[k] ? mins[k] : row.mins[k];
		row.maxs[k] = row.count == 0 || maxs[k] > row.maxs[k] ? maxs[k] : row.maxs[k];
	}
	row.count++;
}

/** The supply model tables (plugin start): table, model, scale, shape at scale 1, and for a faucet its loot time. */
void Supply_Tables()
{
	Supply_Row(g_SupplyDrop[HOLIDAY_NONE], "models/props_island/mannco_case_small.mdl", "2.0", "-24.6 -23.2 -23 24 23.2 23");
	Supply_Row(g_SupplyDrop[HOLIDAY_APRILFOOLS], "models/props_lakeside_event/bomb_temp.mdl", "2.2", SHAPE_BOMB);
	Supply_Row(g_SupplyDrop[HOLIDAY_BIRTHDAY], "models/items/medkit_large_bday.mdl", "2.0", "22.5 3.45 8.7; 16.4 8.7 24.6 0.6 0.6; 13 24.6 27.2 -1.5 -1.5; 0.8 2 27.2 2.2 3.8 35.2");
	Supply_Row(g_SupplyDrop[HOLIDAY_HALLOWEEN], "models/props_halloween/jackolantern_01.mdl", "3.0", SHAPE_PUMPKIN);
	Supply_Row(g_SupplyDrop[HOLIDAY_CHRISTMAS], "models/props_foliage/tree_pine_huge_snow.mdl", "0.5",
		"-42 -42 0 42 42 110; " ... // trunk
		"214 110 232; 160.1 232 350; 132.7 350 464; " ... // branches, narrowing to the top
		"118.6 464 580; 86 580 696 0 20; 29.1 696 774 0 24");

	Supply_Row(g_SupplyChest[HOLIDAY_NONE], "models/props_island/mannco_case_large.mdl", "1.0", "-24.3 -44 -23 24.5 44 23");
	Supply_Row(g_SupplyChest[HOLIDAY_APRILFOOLS], "models/props_lakeside_event/bomb_temp.mdl", "1.3", SHAPE_BOMB);
	Supply_Row(g_SupplyChest[HOLIDAY_BIRTHDAY], "models/items/medkit_medium_bday.mdl", "2.0", "18.4 3.45 5.7; 9.05 5.7 12.2 -1 0.5; 5.78 12.2 15.5 -2 2.2; -10.2 -2.5 15.5 5.5 3.5 18.4; 5.3 -4.2 18.4 10 -2 22.6; 7.8 -6.5 22.6 13.4 -4 29.1");
	Supply_Row(g_SupplyChest[HOLIDAY_HALLOWEEN], "models/props_manor/coffin_01.mdl", "1.0", "-60.5 -25.5 0 60.5 25.5 23.8; -55 -20 23.8 55 20 28.5");
	Supply_Row(g_SupplyChest[HOLIDAY_CHRISTMAS], "models/items/tf_gift.mdl", "2.5", SHAPE_GIFT);

	Supply_Row(g_GemHoliday[HOLIDAY_NONE], "", "2.0", "");
	Supply_Row(g_GemHoliday[HOLIDAY_APRILFOOLS], "models/props_lakeside_event/bomb_temp.mdl", "1.0", SHAPE_BOMB);
	Supply_Row(g_GemHoliday[HOLIDAY_BIRTHDAY], "models/items/medkit_small_bday.mdl", "1.5", "6.6 3.45 21.7");
	Supply_Row(g_GemHoliday[HOLIDAY_HALLOWEEN], "models/props_halloween/jackolantern_01.mdl", "1.0", SHAPE_PUMPKIN);
	Supply_Row(g_GemHoliday[HOLIDAY_CHRISTMAS], "models/items/tf_gift.mdl", "1.0", SHAPE_GIFT);

	Supply_Row(g_Vault, "models/props_island/small_yeti_container01.mdl", "1.2", "-57.6 -42 0 52.8 42 98.9");

	Supply_Row(g_Container[CONTAINER_TRASHBAG], "models/props_soho/trashbag001.mdl", "1.0", "22.3 -5.6 23.1; 16.5 23.1 32.7 -1.7 0; -7 -8 32.7 7 7.3 42.3");
	// The prop of the Box Trot taunt. Its loose flaps lie on the floor around it and stay out of the box.
	Supply_Row(g_Container[CONTAINER_CARDBOARDBOX], "models/workshop/player/items/spy/taunt_spy_boxtrot/taunt_spy_boxtrot.mdl", "1.0", "-23.1 -17.7 0 23.1 17.7 38.9");

	Supply_Row(g_Faucet[0], "models/props_halloween/flask_tube.mdl", "20.0", "0.92 -7.4 -1.4; 1.12 -1.4 3.2; 0.79 3.2 4.1", 7.5);
	Supply_Row(g_Faucet[1], "models/props_halloween/flask_erlenmeyer.mdl", "20.0", "3.36 -6.1 -4.5; 2.89 -4.5 -3.5; 2.26 -3.5 -2.5; 1.62 -2.5 -1.5; 1.16 -1.5 3.2; 0.8 3.2 4.1", 9.0);
	Supply_Row(g_Faucet[2], "models/props_halloween/flask_florence.mdl", "20.0", "1.88 -8.9 -7.6; 2.94 -7.6 -3.9; 1.97 -3.9 -3; 0.99 -3 -1.3; 1.12 -1.3 3.2; 0.79 3.2 4.1", 11.0);
	Supply_Row(g_Faucet[3], "models/props_halloween/flask_vial.mdl", "20.0", "3.49 -8.3 -5; 2.86 -5 -3.9; 1.93 -3.9 -3; 1.16 -3 1.7; 0.8 1.7 2.6", 13.0);
	Supply_Row(g_Faucet[4], "models/props_halloween/flask_tub.mdl", "20.0", "3.23 -6.4 0.4; 1.31 0.4 3.2; 0.79 3.2 4.1", 15.0);
	Supply_Row(g_Faucet[5], "models/props_halloween/flask_bottle.mdl", "15.0", SHAPE_BOTTLE, 20.0);
	Supply_Row(g_Faucet[6], "models/passtime/flasks/flask_bottle_red.mdl", "15.0", SHAPE_BOTTLE, 25.0);
	Supply_Row(g_Faucet[7], "models/passtime/flasks/flask_bottle_yellow.mdl", "15.0", SHAPE_BOTTLE, 30.0);
}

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
bool g_bHud;

ConVar g_cvServerType;

// ---- looting state (per client) ----
int g_iPickupItem[MAXPLAYERS + 1] = { INVALID_ENT_REFERENCE, ... };
float g_flPickupTime[MAXPLAYERS + 1];
int g_iLastButtons[MAXPLAYERS + 1];
bool g_bViewingDrop[MAXPLAYERS + 1];
bool g_bInSpawn[MAXPLAYERS + 1];
bool g_bThirdPerson[MAXPLAYERS + 1];
ArrayList g_hOddityPicked[MAXPLAYERS + 1];
ArrayList g_hOddityTaken; // {account, oddity reference} of this round, for who comes back (#3952)
Handle g_hPickupHud;

// ---- per-entity state (index → value; parents as entity references) ----
int g_iOutline[TITAN_ENTITY_SLOTS];      // outline → its owner prop (0 when not an outline)
int g_iOwnOutline[TITAN_ENTITY_SLOTS] = { INVALID_ENT_REFERENCE, ... }; // prop → its outline, removed with it (#1042)
int g_iLootSource[TITAN_ENTITY_SLOTS];
int g_iSupplyDropParent[TITAN_ENTITY_SLOTS] = { INVALID_ENT_REFERENCE, ... };
int g_iVaultParent[TITAN_ENTITY_SLOTS] = { INVALID_ENT_REFERENCE, ... };
int g_iSupplyChestParent[TITAN_ENTITY_SLOTS] = { INVALID_ENT_REFERENCE, ... };
int g_iSupplyFaucetParent[TITAN_ENTITY_SLOTS] = { INVALID_ENT_REFERENCE, ... };
int g_iContainerParent[TITAN_ENTITY_SLOTS] = { INVALID_ENT_REFERENCE, ... };
int g_iContainerType[TITAN_ENTITY_SLOTS]; // CONTAINER_*, while it has a parent
int g_iSupplyDropTimeleft[TITAN_ENTITY_SLOTS];
int g_iShotBox[TITAN_ENTITY_SLOTS] = { INVALID_ENT_REFERENCE, ... };      // visible supply prop → its first shot box; shot box → the next one
int g_iShotBoxOwner[TITAN_ENTITY_SLOTS] = { INVALID_ENT_REFERENCE, ... }; // shot box → its visible supply prop

// ---- saved spawn positions (refreshed every 30–40 s from random players) ----
float g_flPosSupplyDrop[3];
float g_flPosVault[3];
float g_flPosSupplyChest[3][3];
float g_flPosItemDrop[ITEMBOX_SPOTS][3];
float g_flPosFaucet[3];
float g_flPosOddity[7][3];

void Globals_Init()
{
	Supply_Tables();
	g_hPickupHud = CreateHudSynchronizer();
	g_hOddityTaken = new ArrayList(2);
	for (int i = 1; i <= MaxClients; i++)
	{
		g_hOddityPicked[i] = new ArrayList();
	}
}

void Supply_SourceName(int source, char[] out, int maxlen)
{
	strcopy(out, maxlen, g_sSourceNames[source >= 0 && source < SOURCE_COUNT ? source : SOURCE_DEATH]);
}

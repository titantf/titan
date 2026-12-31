// The custom weapons of titan-tf2loadout (titantf/titan#886) on a server, each of the nine on a bot of its class: the
// item, the slot, the shots in the clip and the stats, on the weapon and as TF2 counts with them. First at once with
// TitanTf2Loadout_GiveCustom, then as a player's choice after a resupply and after a spawn. Also: titan_custom_weapons 0
// gives nothing, and a file that is not right is refused without an error. The server has titan-tf2loadout from
// game/tests/custom-weapons.sh, in which a bot counts as a player and test_custom_choose makes a choice. The rows of the
// menu page, a pick in it and the choice after the player left and joined again are tested through its other commands. Not
// tested here: the page on a screen, and the database of SourceMod's cookies. By hand: .github/workflows/plugin-tests.yml.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdktools>
#include <tf2>
#include <tf2_stocks>
#include <tf2attributes>
#include <titan/tf2loadout>
#include "harness.sp"
#include "../titan-tf2loadout/custom_pure.sp"

// Not in our tf2attributes.inc.
native float TF2Attrib_HookValueFloat(float initial, const char[] attributeClass, int entity);
// tf_econ_data
native bool TF2Econ_GetItemName(int defindex, char[] buffer, int maxlen);
native int TF2Econ_TranslateAttributeNameToDefinitionIndex(const char[] name);
native bool TF2Econ_GetAttributeClassName(int attribute, char[] buffer, int maxlen);

/** titan-tf2loadout gives its weapons 0.17 s after a spawn or resupply. */
#define STEP 0.4
/** Steps for each weapon. */
#define PHASES 4
#define GOOD "\"damage bonus\" \"1.2\"\n\"clip size penalty\" \"0.75\"\n"

enum struct Weapon
{
	char file[32];
	TFClassType cls;
	char inherits[40];
	char classname[40];
	int defindex;
	int slot;             // where the player has it (GetPlayerWeaponSlot)
	int clip;             // shots in it, 0 for a weapon without a clip
	char attributes[192]; // name=value, with ; between them. A + for = : TF2 adds it, else it multiplies
}
static const Weapon s_Weapons[] =
{
	{ "scout/pit-stop", TFClass_Scout, "TF_WEAPON_SCATTERGUN", "tf_weapon_scattergun", 13, 0, 4,
		"Reload time decreased=0.75;speed_boost_on_kill+3;clip size penalty=0.67" },
	{ "soldier/siege-bell", TFClass_Soldier, "TF_WEAPON_ROCKETLAUNCHER", "tf_weapon_rocketlauncher", 18, 0, 3,
		"damage bonus=1.2;Blast radius increased=1.15;fire rate penalty=1.35;clip size penalty=0.75" },
	{ "pyro/leaf-blower", TFClass_Pyro, "TF_WEAPON_FLAMETHROWER", "tf_weapon_flamethrower", 21, 0, 0,
		"airblast pushback scale=1.25;airblast cost decreased=0.75;damage penalty=0.8;weapon burn dmg reduced=0.75" },
	{ "demoman/short-fuse", TFClass_DemoMan, "TF_WEAPON_GRENADELAUNCHER", "tf_weapon_grenadelauncher", 19, 0, 3,
		"fuse bonus=0.6;Projectile speed increased=1.15;clip size penalty=0.75" },
	{ "heavy/night-shift", TFClass_Heavy, "TF_WEAPON_MINIGUN", "tf_weapon_minigun", 15, 0, 0,
		"minigun spinup time decreased=0.7;aiming movespeed increased=1.25;damage penalty=0.85;maxammo primary reduced=0.75" },
	{ "engineer/site-foreman", TFClass_Engineer, "TF_WEAPON_WRENCH", "tf_weapon_wrench", 7, 2, 0,
		"Construction rate increased=1.3;maxammo metal increased=1.25;Repair rate decreased=0.75;damage penalty=0.75" },
	{ "medic/house-call", TFClass_Medic, "TF_WEAPON_MEDIGUN", "tf_weapon_medigun", 29, 1, 0,
		"ubercharge rate bonus=1.2;overheal penalty=0.5" },
	{ "sniper/park-ranger", TFClass_Sniper, "TF_WEAPON_SNIPERRIFLE", "tf_weapon_sniperrifle", 14, 0, 0,
		"SRifle Charge rate increased=1.5;aiming movespeed increased=1.5;sniper no headshots+1" },
	{ "spy/paper-trail", TFClass_Spy, "TF_WEAPON_REVOLVER", "tf_weapon_revolver", 24, 0, 6,
		"add cloak on hit+10;Reload time decreased=0.75;damage penalty=0.85" }
};

static int s_iBot;
static int s_iAt;
static ConVar s_cvOn;
/* What the stock weapon of the slot has of each attribute, as TF2 counts with it. */
static float s_flStock[CUSTOM_ATTRS];

public Plugin myinfo =
{
	name = "test-titan-custom-weapons",
	author = "Titan",
	description = "Tests for the custom weapons of titan-tf2loadout",
	version = "1.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-custom-weapons");
	Tests_Run("reader", Test_Reader);
	Tests_Run("choice", Test_Choice);
	s_cvOn = FindConVar("titan_custom_weapons");
	s_iBot = CreateFakeClient("Weapons");
	ChangeClientTeam(s_iBot, 2);
	Tests_Run("off", Test_Off);
	RunAll("now", Test_Now);
	s_iAt = 0;
	Tests_Run("broken file", Test_Broken);
	CreateTimer(STEP, Timer_Step, 0);
}

static void RunAll(const char[] way, Function test)
{
	char name[64];
	for (s_iAt = 0; s_iAt < sizeof(s_Weapons); s_iAt++)
	{
		FormatEx(name, sizeof(name), "%s %s", way, s_Weapons[s_iAt].file);
		Tests_Run(name, test);
	}
}

/** Each weapon as a choice, with a wait after each resupply and spawn; then the convar goes off with a choice made. */
Action Timer_Step(Handle timer, int step)
{
	char name[64];
	int end = sizeof(s_Weapons) * PHASES;
	s_iAt = step < end ? step / PHASES : 0;
	int phase = step < end ? step % PHASES : PHASES + step - end;
	switch (phase)
	{
		case 0:
		{
			FormatEx(name, sizeof(name), "menu %s", s_Weapons[s_iAt].file); // a server command waits while a plugin loads
			Tests_Run(name, Test_Menu);
			FormatEx(name, sizeof(name), "choose %s", s_Weapons[s_iAt].file);
			Tests_Run(name, Test_Pick);
		}
		case 1:
		{
			FormatEx(name, sizeof(name), "resupply %s", s_Weapons[s_iAt].file);
			Tests_Run(name, Test_Resupplied);
		}
		case 2:
		{
			FormatEx(name, sizeof(name), "spawn %s", s_Weapons[s_iAt].file);
			Tests_Run(name, Test_Spawned);
		}
		case 3:
		{
			FormatEx(name, sizeof(name), "no choice %s", s_Weapons[s_iAt].file);
			Tests_Run(name, CheckStock);
		}
		case 4: Tests_Run("off with a choice", Test_TurnOff);
		case 5: Tests_Run("off, resupplied", CheckStock);
		default:
		{
			KickClient(s_iBot);
			Tests_End();
			return Plugin_Stop;
		}
	}
	CreateTimer(STEP, Timer_Step, step + 1);
	return Plugin_Stop;
}

/* ------------------------------------ the reader ------------------------------------- */

void Test_Reader()
{
	CustomWeapon weapon;
	char why[160], extra[96], many[512];
	bool read = ReadText("tf.titan.scout.test-gun", "", GOOD, weapon, why, sizeof(why));
	AssertStrEq("a good file has nothing wrong", why, "");
	AssertTrue("a good file is read", read);
	AssertStrEq("its name", weapon.name, "Test Gun");
	AssertStrEq("its TF2 item", weapon.inherits, "TF_WEAPON_SCATTERGUN");
	AssertEq("its attributes", weapon.count, 2);
	AssertTrue("a value", IsNear(weapon.values[1], 0.75));

	Refused("another weapon than its file name", "tf.titan.scout.other-gun", "", GOOD);
	Refused("a key we do not know", "tf.titan.scout.test-gun", "\"model\" \"x.mdl\"\n", GOOD);
	Refused("one attribute", "tf.titan.scout.test-gun", "", "\"damage bonus\" \"1.2\"\n");
	Refused("no number", "tf.titan.scout.test-gun", "", "\"damage bonus\" \"1.2\"\n\"clip size penalty\" \"much\"\n");
	Refused("a number that is too high", "tf.titan.scout.test-gun", "", "\"damage bonus\" \"1000\"\n\"clip size penalty\" \"0.75\"\n");
	for (int i = 0; i <= CUSTOM_ATTRS; i++)
	{
		Format(many, sizeof(many), "%s\"attribute %d\" \"1\"\n", many, i);
	}
	Refused("too many attributes", "tf.titan.scout.test-gun", "", many);
	// The } closes the weapon, and a second one starts.
	strcopy(extra, sizeof(extra), "}\n\"tf.titan.scout.second\"\n{\n\"name\" \"Second\"\n");
	Refused("two weapons", "tf.titan.scout.test-gun", extra, GOOD);

	char path[PLATFORM_MAX_PATH], names[CUSTOM_ATTRS][64];
	TestPath(path, sizeof(path));
	WriteText(path, "\"Items\"\n{\n\"tf.titan.scout.test-gun\"\n{\n\"name\" \"Test Gun\"\n");
	AssertFalse("a file that was cut off", Custom_Read(path, "scout", "test-gun", weapon, names, why, sizeof(why)));
	AssertTrue("it says why", why[0] != '\0');
	WriteText(path, "");
	AssertFalse("an empty file", Custom_Read(path, "scout", "test-gun", weapon, names, why, sizeof(why)));
	DeleteFile(path);
	AssertFalse("no file", Custom_Read(path, "scout", "test-gun", weapon, names, why, sizeof(why)));
	AssertFalse("a file name with a folder", Custom_Read(path, "scout", "../test-gun", weapon, names, why, sizeof(why)));
	AssertTrue("a number", Custom_IsNumber("-0.5"));
	AssertFalse("not a number", Custom_IsNumber("1.2.3"));
}

static void Refused(const char[] what, const char[] uid, const char[] extra, const char[] attributes)
{
	CustomWeapon weapon;
	char why[160], text[96];
	bool read = ReadText(uid, extra, attributes, weapon, why, sizeof(why));
	FormatEx(text, sizeof(text), "refused: %s", what);
	AssertFalse(text, read);
	FormatEx(text, sizeof(text), "it says why: %s", what);
	AssertTrue(text, why[0] != '\0');
}

static bool ReadText(const char[] uid, const char[] extra, const char[] attributes, CustomWeapon weapon, char[] why, int maxlen)
{
	char path[PLATFORM_MAX_PATH], names[CUSTOM_ATTRS][64], text[1024];
	FormatEx(text, sizeof(text),
		"\"Items\"\n{\n\"%s\"\n{\n\"name\" \"Test Gun\"\n\"inherits\" \"TF_WEAPON_SCATTERGUN\"\n%s\"attributes_game\"\n{\n%s}\n}\n}\n",
		uid, extra, attributes);
	TestPath(path, sizeof(path));
	WriteText(path, text);
	bool read = Custom_Read(path, "scout", "test-gun", weapon, names, why, maxlen);
	DeleteFile(path);
	return read;
}

static void TestPath(char[] path, int maxlen)
{
	BuildPath(Path_SM, path, maxlen, "data/test-custom-weapon.txt");
}

static void WriteText(const char[] path, const char[] text)
{
	File file = OpenFile(path, "w");
	AssertTrue("the test can write a file", file != null);
	file.WriteString(text, false);
	delete file;
}

void Test_Choice()
{
	char choice[CUSTOM_CHOICE], id[CUSTOM_ID];
	Custom_ChoiceSet(choice, sizeof(choice), 1, "house-call");
	AssertStrEq("one slot", choice, ";house-call;");
	Custom_ChoiceSet(choice, sizeof(choice), 0, "pit-stop");
	Custom_ChoiceGet(choice, 0, id, sizeof(id));
	AssertStrEq("the first slot", id, "pit-stop");
	Custom_ChoiceGet(choice, 1, id, sizeof(id));
	AssertStrEq("the second slot stays", id, "house-call");
	Custom_ChoiceGet(choice, 2, id, sizeof(id));
	AssertStrEq("the third slot is empty", id, "");
	Custom_ChoiceSet(choice, sizeof(choice), 0, "");
	Custom_ChoiceSet(choice, sizeof(choice), 1, "");
	AssertStrEq("nothing is chosen any more", choice, "");
	Custom_ChoiceGet("../api;;", 0, id, sizeof(id));
	AssertStrEq("a wrong text is no choice", id, "");
}

/* ------------------------------------ the weapons ------------------------------------ */

void Test_Off()
{
	char id[CUSTOM_ID];
	AssertTrue("titan-tf2loadout is here", s_cvOn != null);
	AssertEq("custom weapons are off by default", s_cvOn.IntValue, 0);
	for (s_iAt = 0; s_iAt < sizeof(s_Weapons); s_iAt++)
	{
		Spawn();
		int own = GetPlayerWeaponSlot(s_iBot, s_Weapons[s_iAt].slot);
		Id(id);
		AssertEq("no custom weapon", TitanTf2Loadout_GiveCustom(s_iBot, id), -1);
		AssertEq("the same weapon in the slot", GetPlayerWeaponSlot(s_iBot, s_Weapons[s_iAt].slot), own);
		CheckStock();
	}
	s_cvOn.SetInt(1);
}

void Test_Now()
{
	char id[CUSTOM_ID];
	Spawn();
	ReadStock();
	Id(id);
	Check(TitanTf2Loadout_GiveCustom(s_iBot, id));
}

/** The page has the weapon; a pick is marked and is there again after a new join, and its last row takes it back. */
void Test_Menu()
{
	char id[CUSTOM_ID], rows[512], again[512], row[2][128], picked[3][128], text[32], none[8];
	Id(id);
	Page(rows, sizeof(rows));
	AssertEq("one weapon, one row", ExplodeString(rows, "|", row, sizeof(row), sizeof(row[])), 2);
	FormatEx(text, sizeof(text), "%s=", id);
	AssertEq("the row is the weapon", StrContains(row[0], text), 0);
	AssertTrue("the row has its name and is not in use", strlen(row[0]) > strlen(text) + 4 && StrContains(rows, "(in use)") == -1);
	Pick(id);
	Page(rows, sizeof(rows));
	AssertEq("two rows after the pick", ExplodeString(rows, "|", picked, sizeof(picked), sizeof(picked[])), 3);
	AssertEq("the first row is still the weapon", StrContains(picked[0], text), 0);
	AssertTrue("it is in use", StrContains(picked[0], " (in use)") > 0);
	FormatEx(none, sizeof(none), "-%d", s_Weapons[s_iAt].slot);
	FormatEx(text, sizeof(text), "%s=", none);
	AssertEq("the second row takes it back", StrContains(picked[1], text), 0);

	Pick("no-such-weapon");
	Page(again, sizeof(again));
	AssertStrEq("a weapon that is gone changes nothing", again, rows);
	ServerCommand("test_custom_rejoin %d", s_iBot);
	ServerExecute();
	Page(again, sizeof(again));
	AssertStrEq("the same choice after a new join", again, rows);
	Pick(none);
	ServerCommand("test_custom_rejoin %d", s_iBot);
	ServerExecute();
	Page(again, sizeof(again));
	AssertEq("one row again, after a new join too", ExplodeString(again, "|", picked, sizeof(picked), sizeof(picked[])), 2);
	AssertStrEq("the row is as it was", picked[0], row[0]);
}

/** The rows of the "Custom weapons" page of the weapon's class: info=text, with | after each. "" when it has no page. */
static void Page(char[] rows, int maxlen)
{
	ServerCommand("test_custom_page %d %d", s_iBot, view_as<int>(s_Weapons[s_iAt].cls));
	ServerExecute();
	ConVar convar = FindConVar("test_custom_rows");
	AssertTrue("titan-tf2loadout tells the rows", convar != null);
	convar.GetString(rows, maxlen);
}

static void Pick(const char[] info)
{
	ServerCommand("test_custom_pick %d %d \"%s\"", s_iBot, view_as<int>(s_Weapons[s_iAt].cls), info);
	ServerExecute();
}

/** custom-weapons.sh puts a file that was cut off with those of the Scout. */
void Test_Broken()
{
	char path[PLATFORM_MAX_PATH];
	BuildPath(Path_SM, path, sizeof(path), "configs/titan/custom-weapons/scout/broken.txt");
	AssertTrue("the broken file is on the server", FileExists(path));
	Spawn();
	AssertEq("no weapon from a broken file", TitanTf2Loadout_GiveCustom(s_iBot, "broken"), -1);
	AssertEq("no weapon of another class", TitanTf2Loadout_GiveCustom(s_iBot, "siege-bell"), -1);
	CheckStock();
}

void Test_Pick()
{
	char id[CUSTOM_ID];
	Spawn();
	ReadStock();
	Id(id);
	Choose(id);
	TF2_RegeneratePlayer(s_iBot);
}

void Test_Resupplied()
{
	Check(GetPlayerWeaponSlot(s_iBot, s_Weapons[s_iAt].slot));
	Spawn();
}

void Test_Spawned()
{
	Check(GetPlayerWeaponSlot(s_iBot, s_Weapons[s_iAt].slot));
	Choose("");
	TF2_RegeneratePlayer(s_iBot);
}

void Test_TurnOff()
{
	char id[CUSTOM_ID], rows[64];
	Spawn();
	Id(id);
	Choose(id);
	s_cvOn.SetInt(0);
	Page(rows, sizeof(rows));
	AssertStrEq("no page while it is off", rows, "");
	TF2_RegeneratePlayer(s_iBot);
}

/** The bot picks a weapon as in the menu, "" for none. */
static void Choose(const char[] id)
{
	ServerCommand("test_custom_choose %d %d \"%s\"", s_iBot, s_Weapons[s_iAt].slot, id);
	ServerExecute();
}

/** "pit-stop" out of "scout/pit-stop". */
static void Id(char id[CUSTOM_ID])
{
	strcopy(id, sizeof(id), s_Weapons[s_iAt].file[FindCharInString(s_Weapons[s_iAt].file, '/') + 1]);
}

/* ------------------------------------- the checks ------------------------------------ */

/** The bot is alive, in the class of the weapon, with TF2's own items. */
static void Spawn()
{
	TFClassType cls = s_Weapons[s_iAt].cls;
	TF2_SetPlayerClass(s_iBot, cls);
	SetEntProp(s_iBot, Prop_Send, "m_iDesiredPlayerClass", view_as<int>(cls));
	TF2_RespawnPlayer(s_iBot);
	AssertTrue("the bot is alive", IsPlayerAlive(s_iBot));
	AssertEq("the bot's class", TF2_GetPlayerClass(s_iBot), cls);
}

static void ReadStock()
{
	int own = GetPlayerWeaponSlot(s_iBot, s_Weapons[s_iAt].slot);
	AssertTrue("a stock weapon in the slot", own > MaxClients);
	char attributes[CUSTOM_ATTRS][64];
	int count = Attributes(attributes);
	for (int i = 0; i < count; i++)
	{
		float value;
		bool adds = Split(attributes[i], value);
		s_flStock[i] = Counts(own, attributes[i], adds);
	}
}

/** The bot has TF2's own weapon in the slot, without one of the custom stats. */
void CheckStock()
{
	int own = GetPlayerWeaponSlot(s_iBot, s_Weapons[s_iAt].slot);
	AssertTrue("a weapon in the slot", own > MaxClients);
	char attributes[CUSTOM_ATTRS][64];
	int count = Attributes(attributes);
	for (int i = 0; i < count; i++)
	{
		float value;
		Split(attributes[i], value);
		AssertTrue("no custom stat on it", TF2Attrib_GetByName(own, attributes[i]) == Address_Null);
	}
}

static void Check(int weapon)
{
	char text[128];
	AssertTrue("a weapon is made", weapon > MaxClients && IsValidEntity(weapon));
	AssertEq("it is in the slot", GetPlayerWeaponSlot(s_iBot, s_Weapons[s_iAt].slot), weapon);
	AssertEq("it is the bot's", GetEntPropEnt(weapon, Prop_Send, "m_hOwnerEntity"), s_iBot);
	AssertEq("item", GetEntProp(weapon, Prop_Send, "m_iItemDefinitionIndex"), s_Weapons[s_iAt].defindex);
	GetEntityClassname(weapon, text, sizeof(text));
	AssertStrEq("class of the entity", text, s_Weapons[s_iAt].classname);
	TF2Econ_GetItemName(s_Weapons[s_iAt].defindex, text, sizeof(text));
	AssertStrEq("name of the item", text, s_Weapons[s_iAt].inherits);
	if (s_Weapons[s_iAt].clip > 0)
	{
		AssertEq("shots in the clip", GetEntProp(weapon, Prop_Send, "m_iClip1"), s_Weapons[s_iAt].clip);
	}

	char attributes[CUSTOM_ATTRS][64];
	int count = Attributes(attributes);
	for (int i = 0; i < count; i++)
	{
		float value;
		bool adds = Split(attributes[i], value);
		Address attribute = TF2Attrib_GetByName(weapon, attributes[i]);
		FormatEx(text, sizeof(text), "it has %s", attributes[i]);
		AssertTrue(text, attribute != Address_Null);
		float has = TF2Attrib_GetValue(attribute);
		if (TF2Attrib_IsIntegerValue(TF2Econ_TranslateAttributeNameToDefinitionIndex(attributes[i])))
		{
			has = float(view_as<int>(has)); // TF2 keeps a whole number in it
		}
		FormatEx(text, sizeof(text), "%s is %.3f, wanted %.3f", attributes[i], has, value);
		AssertTrue(text, IsNear(has, value));
		float counts = Counts(weapon, attributes[i], adds);
		float wanted = adds ? s_flStock[i] + value : s_flStock[i] * value;
		FormatEx(text, sizeof(text), "TF2 counts %s as %.3f, wanted %.3f, stock %.3f", attributes[i], counts, wanted, s_flStock[i]);
		AssertTrue(text, IsNear(counts, wanted));
	}
}

/** What TF2 itself gets for this attribute when it asks the weapon. */
static float Counts(int weapon, const char[] name, bool adds)
{
	char attributeClass[64];
	int attribute = TF2Econ_TranslateAttributeNameToDefinitionIndex(name);
	AssertTrue("TF2 has the attribute", attribute != -1
		&& TF2Econ_GetAttributeClassName(attribute, attributeClass, sizeof(attributeClass)));
	return TF2Attrib_HookValueFloat(adds ? 0.0 : 1.0, attributeClass, weapon);
}

static int Attributes(char list[CUSTOM_ATTRS][64])
{
	return ExplodeString(s_Weapons[s_iAt].attributes, ";", list, sizeof(list), sizeof(list[]));
}

/** "name=value" or "name+value" becomes the name; true for one that TF2 adds. */
static bool Split(char attribute[64], float &value)
{
	int at = FindCharInString(attribute, '=');
	bool adds = at == -1;
	if (adds)
	{
		at = FindCharInString(attribute, '+');
	}
	value = StringToFloat(attribute[at + 1]);
	attribute[at] = '\0';
	return adds;
}

static bool IsNear(float a, float b)
{
	return FloatAbs(a - b) < 0.001;
}

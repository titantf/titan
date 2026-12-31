// Tests of titan-server/navspawns.sp (#2834) on the map of the test server: TF2 makes the same marks with fewer spawn points.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdktools>
#include <dhooks>

#include "harness.sp"
#include "../titan-server/navspawns.sp"

/** The part of a navigation area that is compared, in numbers of 4 bytes. TF2's marks are in it, else "TF2 marks areas" fails. */
#define AREA_CELLS 128
#define TEST_GAMEDATA "test-titan-navspawns"

Address g_pMesh, g_pAreas;
Handle g_hMark, g_hWipe;
bool g_bVaries[AREA_CELLS];

public Plugin myinfo =
{
	name = "Titan tests: titan-server navspawns",
	author = "Titan",
	description = "SourceMod tests of titan-server/navspawns.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-server-navspawns");
	Tests_Run("NavSpawns_Off", Test_Off);
	Tests_Run("the marks", Test_Marks);
	Tests_End();
}

/** Each room with the teams that have a spawn point in it that is on. */
void Rooms(char[] text, int size, int &on)
{
	text[0] = '\0';
	on = 0;
	int room = -1, spot = -1;
	float origin[3];
	while ((spot = FindEntityByClassname(spot, "info_player_teamspawn")) != -1)
	{
		on += GetEntProp(spot, Prop_Data, "m_bDisabled") ? 0 : 1;
	}
	while ((room = FindEntityByClassname(room, "func_respawnroom")) != -1)
	{
		int teams;
		spot = -1;
		while ((spot = FindEntityByClassname(spot, "info_player_teamspawn")) != -1)
		{
			GetEntPropVector(spot, Prop_Data, "m_vecAbsOrigin", origin);
			if (!GetEntProp(spot, Prop_Data, "m_bDisabled") && NavSpawns_IsIn(room, origin))
			{
				teams |= 1 << GetEntProp(spot, Prop_Data, "m_iTeamNum");
			}
		}
		Format(text, size, "%s%d ", text, teams);
	}
}

void Test_Off()
{
	g_hNavSpawnsOff = new ArrayList();
	char all[256], fewer[256], again[256];
	int on, left, back;
	Rooms(all, sizeof(all), on);
	NavSpawns_Off();
	Rooms(fewer, sizeof(fewer), left);
	NavSpawns_On();
	Rooms(again, sizeof(again), back);
	PrintToServer("rooms: %s, points on: %d, while TF2 marks: %d", all, on, left);
	AssertTrue("the map has spawn rooms with points", StrContains(all, "4") != -1 || StrContains(all, "8") != -1);
	AssertStrEq("each room keeps its teams", fewer, all);
	AssertTrue("fewer points", left < on);
	AssertEq("counted", g_iNavSpawnsLeftOut, on - left);
	AssertEq("all on again", back, on);
	AssertStrEq("as before", again, all);
	AssertEq("nothing waits", g_hNavSpawnsOff.Length, 0);
	delete g_hNavSpawnsOff;
}

/** TF2's own functions, by name. */
bool Functions()
{
	char path[PLATFORM_MAX_PATH];
	BuildPath(Path_SM, path, sizeof(path), "gamedata/%s.txt", TEST_GAMEDATA);
	File file = OpenFile(path, "w");
	if (file == null)
	{
		return false;
	}
	static const char names[][][] =
	{
		{ "mesh", "@TheNavMesh" },
		{ "areas", "@TheNavAreas" },
		{ "mark", "@_ZN10CTFNavMesh12DecorateMeshEv" },
		{ "wipe", "@_ZN10CTFNavMesh23RemoveAllMeshDecorationEv" }
	};
	// SourceMod reads one setting or one brace a line.
	file.WriteLine("\"Games\"\n{\n\"tf\"\n{\n\"Signatures\"\n{");
	for (int i = 0; i < sizeof(names); i++)
	{
		file.WriteLine("\"%s\"\n{\n\"library\" \"server\"\n\"linux\" \"%s\"\n}", names[i][0], names[i][1]);
	}
	file.WriteLine("}\n}\n}");
	delete file;
	GameData conf = new GameData(TEST_GAMEDATA);
	Address mesh = conf.GetMemSig("mesh");
	g_pAreas = conf.GetMemSig("areas");
	g_pMesh = mesh == Address_Null ? Address_Null : LoadFromAddress(mesh, NumberType_Int32);
	StartPrepSDKCall(SDKCall_Raw);
	PrepSDKCall_SetFromConf(conf, SDKConf_Signature, "mark");
	g_hMark = EndPrepSDKCall();
	StartPrepSDKCall(SDKCall_Raw);
	PrepSDKCall_SetFromConf(conf, SDKConf_Signature, "wipe");
	g_hWipe = EndPrepSDKCall();
	delete conf;
	DeleteFile(path);
	return g_pMesh != Address_Null && g_pAreas != Address_Null && g_hMark != null && g_hWipe != null;
}

ArrayList Areas()
{
	ArrayList list = new ArrayList(AREA_CELLS);
	int count = LoadFromAddress(g_pAreas + view_as<Address>(12), NumberType_Int32);
	Address areas = LoadFromAddress(g_pAreas, NumberType_Int32);
	int cells[AREA_CELLS];
	for (int i = 0; i < count; i++)
	{
		Address area = LoadFromAddress(areas + view_as<Address>(i * 4), NumberType_Int32);
		for (int c = 0; c < AREA_CELLS; c++)
		{
			cells[c] = LoadFromAddress(area + view_as<Address>(c * 4), NumberType_Int32);
		}
		list.PushArray(cells);
	}
	return list;
}

/** Cells that differ, without those that TF2 changes each time. */
int Different(const char[] what, ArrayList a, ArrayList b)
{
	int count, cells[AREA_CELLS];
	for (int i = 0; i < a.Length; i++)
	{
		for (int c = 0; c < AREA_CELLS; c++)
		{
			if (!g_bVaries[c] && a.Get(i, c) != b.Get(i, c))
			{
				if (!cells[c]++)
				{
					PrintToServer("%s: cell %d, first in area %d: %x, %x", what, c, i, a.Get(i, c), b.Get(i, c));
				}
				count++;
			}
		}
	}
	for (int c = 0; c < AREA_CELLS; c++)
	{
		if (cells[c])
		{
			PrintToServer("%s: cell %d differs in %d of %d areas", what, c, cells[c], a.Length);
		}
	}
	return count;
}

/** The state of the areas after TF2 took its marks away and made them again. */
ArrayList Marked()
{
	SDKCall(g_hWipe, g_pMesh);
	SDKCall(g_hMark, g_pMesh);
	return Areas();
}

void Test_Marks()
{
	bool found = Functions();
	AssertTrue("TF2's functions are found", found);
	if (!found)
	{
		return;
	}
	SDKCall(g_hWipe, g_pMesh);
	ArrayList none = Areas();
	ArrayList first = Marked();
	ArrayList before = Marked();
	AssertTrue("the map has areas", none.Length > 0);
	// Without the hook: what is not the same twice, such as the number of the last search, says nothing about the marks.
	Different("twice without the hook", first, before);
	int varies;
	for (int c = 0; c < AREA_CELLS; c++)
	{
		for (int i = 0; i < first.Length && !g_bVaries[c]; i++)
		{
			g_bVaries[c] = first.Get(i, c) != before.Get(i, c);
		}
		varies += g_bVaries[c] ? 1 : 0;
	}
	AssertTrue("almost all is the same twice", varies <= 2);
	SDKCall(g_hWipe, g_pMesh);
	ArrayList wiped = Areas();
	int marks = Different("marks", wiped, before);
	NavSpawns_Init();
	AssertTrue("hooked", g_hNavSpawns != null);
	ArrayList after = Marked();
	PrintToServer("areas: %d, marks: %d, points on: %d, left out: %d", none.Length, marks, g_iNavSpawnsOn, g_iNavSpawnsLeftOut);
	AssertTrue("TF2 marks areas", marks > 0);
	AssertTrue("some points were left out", g_iNavSpawnsLeftOut > 0);
	AssertEq("the same marks", Different("with the hook", before, after), 0);
	// A mark that stays could not be missed above.
	AssertEq("no mark stays", Different("stays", none, wiped), 0);
	int on;
	char rooms[256];
	Rooms(rooms, sizeof(rooms), on);
	AssertEq("all points on again", on, g_iNavSpawnsOn);
}

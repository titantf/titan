// Test plugin of game/tests/upgrade-lists.sh (titantf/titan#1675): a Scout and a Soldier, both bots, at the upgrade
// station of a Machine Attacks map or TF2's own Decoy, next to the real titan-mvm built with TITAN_BOTS_BUY. Never on a live server.
//
//   uptest own    each player has their own list
//   uptest off    titan_mvm_own_lists 0: one list for everybody, as the maps have it
//   uptest extended   on a map with TF2's own list: the extended upgrades (titantf/titan#1640)
//
// The buys take the way of a real station click: MVM_Upgrade from the bot, with a place in the bot's own list. What the
// place has to be comes from this file's own reading of the map's list. The checks are the cash TF2 takes and the
// attribute on the weapon or player afterwards. Lines: "UPTEST ok: ...", "UPTEST FAIL: ...", at the end "UPTEST DONE".
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdktools>
#include <sdkhooks>
#include <tf2>
#include <tf2_stocks>
#include <entitylump>
#include <profiler>

#define CASH 30000
#define NO_ATTR -777.0
#define AUTO_SECONDS 15
/** TF2's own upgrades: the extended ones come after them. */
#define STOCK 63

enum struct Entry
{
	char attr[64];
	int cost;
	int group;
}

bool g_bOwn;
bool g_bExt;          // the extended upgrades: own lists too, but no signs
char g_sMode[16];
int g_iStep;
int g_iWait;
int g_iFails;
int g_iEvents;
int g_iKitTick[MAXPLAYERS + 1];
int g_iKits[MAXPLAYERS + 1];      // in that tick
int g_iKitsMost;                  // since auto-upgrade started
int g_iScout;
int g_iSoldier;
int g_iOut = -1;      // takes a number from a script: its "speed"
char g_sFirst[PLATFORM_MAX_PATH];
char g_sEvent[PLATFORM_MAX_PATH];
Handle g_hTimer;

public Plugin myinfo =
{
	name = "Titan test: upgrade lists",
	author = "Titan",
	description = "Buys from two lists with two bots",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	RegServerCmd("uptest", Command_Test);
	HookEvent("upgrades_file_changed", OnListForAll);
	HookEvent("post_inventory_application", OnKit);
}

/** TF2 gives a player their whole kit (titantf/titan#6866). */
public void OnKit(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (client < 1 || (client != g_iScout && client != g_iSoldier))
	{
		return;
	}
	g_iKits[client] = GetGameTickCount() == g_iKitTick[client] ? g_iKits[client] + 1 : 1;
	g_iKitTick[client] = GetGameTickCount();
	g_iKitsMost = g_iKits[client] > g_iKitsMost ? g_iKits[client] : g_iKitsMost;
}

public void OnMapStart()
{
	g_hTimer = null;
	g_iScout = 0;
	g_iSoldier = 0;
	g_iOut = -1;
}

/** Only sees the message when it goes to everybody. */
public void OnListForAll(Event event, const char[] name, bool dontBroadcast)
{
	g_iEvents++;
	// The map goes back to TF2's list after a lost wave: a class list that came stays noted.
	if (StrContains(g_sEvent, "mvm_pu") == -1)
	{
		event.GetString("path", g_sEvent, sizeof(g_sEvent));
	}
}

void Check(bool ok, const char[] format, any ...)
{
	char text[400];
	VFormat(text, sizeof(text), format, 3);
	g_iFails += ok ? 0 : 1;
	LogMessage("UPTEST %s: %s", ok ? "ok" : "FAIL", text);
}

Action Command_Test(int args)
{
	GetCmdArg(1, g_sMode, sizeof(g_sMode));
	g_bExt = StrEqual(g_sMode, "extended");
	g_bOwn = g_bExt || StrEqual(g_sMode, "own");
	g_iStep = 0;
	g_iWait = 0;
	g_iFails = 0;
	delete g_hTimer;
	g_hTimer = CreateTimer(1.0, Tick, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	return Plugin_Handled;
}

bool Here(int bot)
{
	return bot > 0 && IsClientInGame(bot) && IsPlayerAlive(bot);
}

Action Tick(Handle timer)
{
	if (g_iStep > 0)
	{
		Human(g_iScout);
		Human(g_iSoldier);
	}
	if (g_iStep > 1)
	{
		Keep(g_iScout);
		Keep(g_iSoldier);
	}
	if (g_iWait > 0)
	{
		g_iWait--;
		return Plugin_Continue;
	}
	int step = g_iStep++;
	switch (step)
	{
		case 0:
		{
			g_iScout = CreateFakeClient("Test Scout");
			g_iSoldier = CreateFakeClient("Test Soldier");
			g_iWait = 3;
		}
		case 1:
		{
			Join(g_iScout, TFClass_Scout);
			Join(g_iSoldier, TFClass_Soldier);
			g_iOut = CreateEntityByName("info_target");
			DispatchSpawn(g_iOut);
			g_iWait = 4;
		}
		case 2:
		{
			if (!Here(g_iScout) || !Here(g_iSoldier))
			{
				Check(false, "the bots are not in the game");
				return End();
			}
			FakeClientCommand(g_iScout, "sm_autoupgrade off");
			FakeClientCommand(g_iSoldier, "sm_autoupgrade off");
			GameRules_GetPropString("m_pszCustomUpgradesFile", g_sFirst, sizeof(g_sFirst));
			g_iEvents = 0;
			g_sEvent[0] = '\0';
			if (!g_bOwn || g_bExt)
			{
				g_iStep = g_bExt ? 50 : 20;
				return Plugin_Continue;
			}
		}
		case 3: BuyList(g_iScout, "mvm_pu_scout");
		case 4: BuyList(g_iSoldier, "mvm_pu_soldier");
		case 5:
		{
			Sell(g_iScout, "mvm_pu_scout");
			Shoot(g_iScout, "p");
			g_iWait = 2;
		}
		case 6:
		{
			BuyList(g_iScout, "mvm_pu");
			BuyList(g_iSoldier, "mvm_pu_soldier"); // the Scout's sign did not change it
			SetCash(g_iScout, CASH);
			Station(g_iScout, true);
			Order(g_iScout, 0, 999, 1);
			Station(g_iScout, false);
			Check(Cash(g_iScout) == CASH, "a place that is not in the list buys nothing");
			// The screen is open: a sign waits.
			Station(g_iScout, true);
			Shoot(g_iScout, "me");
			g_iWait = 2;
		}
		case 7: Station(g_iScout, false);
		case 8: BuyList(g_iScout, "mvm_pu_medic");
		case 9: BuyList(g_iSoldier, "mvm_pu_soldier");
		case 10: g_iStep = 20;

		// The extended upgrades: the station's panel, then what !upgrades shows.
		case 50: BuyList(g_iScout, "extended_scout");
		case 51: BuyList(g_iSoldier, "extended_soldier");
		case 52: Sell(g_iScout, "extended_scout", STOCK);
		case 53: BuyShown(g_iScout, "scout");
		case 54: BuyShown(g_iSoldier, "soldier");
		case 55: g_iStep = 20;

		// Auto-upgrade in a wave.
		case 20:
		{
			Clear(g_iScout);
			Clear(g_iSoldier);
			SetCash(g_iScout, 0);
			SetCash(g_iSoldier, 0);
			StartWave();
			g_iWait = 5;
		}
		case 21, 22, 23, 24, 25, 26:
		{
			if (!Fighting())
			{
				StartWave();
				g_iWait = 8;
				return Plugin_Continue;
			}
			g_iStep = 27;
		}
		case 27:
		{
			Check(Fighting(), "a wave is running");
			// Another class's sign: with own lists it is nobody else's business.
			if (!g_bExt)
			{
				Shoot(g_iScout, g_bOwn ? "sn" : "sc");
			}
			g_iWait = 1;
		}
		case 28:
		{
			LogMessage("UPTEST auto-upgrade starts in the wave");
			g_iKitsMost = 0;
			FakeClientCommand(g_iScout, "sm_autoupgrade on");
			FakeClientCommand(g_iSoldier, "sm_autoupgrade on");
		}
		case 29:
		{
			static int seconds;
			seconds = seconds >= AUTO_SECONDS ? 0 : seconds;
			SetEntProp(g_iScout, Prop_Send, "m_bInUpgradeZone", 1);
			SetEntProp(g_iSoldier, Prop_Send, "m_bInUpgradeZone", 1);
			SetCash(g_iScout, CASH);
			SetCash(g_iSoldier, CASH);
			if (++seconds < AUTO_SECONDS)
			{
				g_iStep = 29;
			}
		}
		case 30:
		{
			Check(Fighting(), "still the same wave after auto-upgrade");
			LogMessage("UPTEST auto-upgrade stops");
			Check(g_iKitsMost == 1, "auto-upgrade gives the kit once per batch, not after each level (most in one tick: %d)", g_iKitsMost);
			FakeClientCommand(g_iScout, "sm_autoupgrade off");
			FakeClientCommand(g_iSoldier, "sm_autoupgrade off"); // or it buys more of what step 46 looks at
			g_iStep = 63;
		}
		// Between two waves: TF2 refunds nothing while one runs.
		case 60: g_iStep = Two_Tick() ? 61 : 60;
		case 61:
		{
			Two_Stop();
			g_iWait = 1;
		}
		case 62:
		{
			Two_Check();
			Lend_Start();
			g_iStep = 64;
		}
		case 64: g_iStep = Lend_Tick() ? 31 : 64;
		case 63:
		{
			Refund(g_iScout, "Scout");
			Refund(g_iSoldier, "Soldier");
			g_iStep = 47;
			g_iWait = 1;
		}
		case 47:
		{
			Gone(g_iScout);
			Gone(g_iSoldier);
			g_iStep = 40;
		}
		// 40 to 47 and 60 to 65 come before this one.
		case 31:
		{
			if (!g_bOwn)
			{
				Check(g_iEvents > 0 && StrContains(g_sEvent, "mvm_pu") != -1, "off: a sign changed the list for everybody (%d messages, noted %s)", g_iEvents, g_sEvent);
				return End();
			}
			TF2_SetPlayerClass(g_iScout, TFClass_Pyro);
			TF2_RespawnPlayer(g_iScout);
			g_iWait = 2;
		}
		case 32: BuyList(g_iScout, g_bExt ? "extended_pyro" : "mvm_pu_pyro");
		case 33:
		{
			ServerCommand("tf_mvm_jump_to_wave 1"); // the round starts again, and the map makes its signs again
			g_iWait = 8;
		}
		case 34:
		{
			if (!IsPlayerAlive(g_iSoldier))
			{
				TF2_RespawnPlayer(g_iSoldier);
			}
			if (!g_bExt)
			{
				Shoot(g_iSoldier, "po");
			}
			g_iWait = 2;
		}
		case 35:
		{
			BuyList(g_iSoldier, g_bExt ? "extended_soldier" : "mvm_pu_po");
			if (!g_bExt)
			{
				Shoot(g_iSoldier, "pa", true);
			}
			char now[PLATFORM_MAX_PATH];
			GameRules_GetPropString("m_pszCustomUpgradesFile", now, sizeof(now));
			Check(StrEqual(now, g_sFirst), "the game still names the map's first list (%s, now %s)", g_sFirst, now);
			Check(g_iEvents == 0, "no list went to everybody (%d messages, last \"%s\")", g_iEvents, g_sEvent);
			return End();
		}

		// What they bought stays after a respawn and after a lost wave.
		case 40:
		{
			if (g_bExt)
			{
				BuyOne(g_iScout, "extended_scout", STOCK);
				BuyOne(g_iSoldier, "extended_soldier", STOCK);
				return Plugin_Continue;
			}
			Shoot(g_iScout, "sc");
			g_iWait = 2;
		}
		case 41:
		{
			if (!g_bExt)
			{
				BuyOne(g_iScout, "mvm_pu_scout");
				BuyOne(g_iSoldier, g_bOwn ? "mvm_pu_soldier" : "mvm_pu_scout");
			}
			TF2_RespawnPlayer(g_iScout);
			TF2_RespawnPlayer(g_iSoldier);
			g_iWait = 2;
		}
		case 42:
		{
			StillHas(g_iScout, "a respawn");
			StillHas(g_iSoldier, "a respawn");
			ServerCommand("tf_mvm_checkpoint"); // as TF2 does after each won wave
			g_iWait = 1;
		}
		case 43:
		{
			LoseWave();
			g_iWait = 10;
		}
		case 44, 45:
		{
			static int waited;
			bool back = GameRules_GetRoundState() != RoundState_TeamWin && Here(g_iScout) && Here(g_iSoldier);
			if (!back && ++waited < 40)
			{
				g_iStep = 44;
				return Plugin_Continue;
			}
			waited = 0;
			g_iStep = 46;
			g_iWait = 3;
		}
		case 46:
		{
			Check(!Fighting(), "the wave was lost");
			StillHas(g_iScout, "a lost wave");
			StillHas(g_iSoldier, "a lost wave");
			if (!g_bOwn)
			{
				Shoot(g_iScout, "sc"); // some maps are back on TF2's own list after a lost wave
			}
			g_iStep = 65;
			g_iWait = 2;
		}
		case 65:
		{
			Two_Start();
			g_iStep = 60;
		}
	}
	return Plugin_Continue;
}

Action End()
{
	LogMessage("UPTEST DONE %s fails=%d", g_sMode, g_iFails);
	g_hTimer = null;
	return Plugin_Stop;
}

void Join(int bot, TFClassType class)
{
	if (bot < 1)
	{
		return;
	}
	ChangeClientTeam(bot, 2);
	TF2_SetPlayerClass(bot, class);
	TF2_RespawnPlayer(bot);
}

/** TF2 keeps no record of what a bot bought, and counts no bot before a wave. So for TF2 these two are players. */
void Human(int bot)
{
	if (bot > 0 && IsClientInGame(bot))
	{
		SetEntityFlags(bot, GetEntityFlags(bot) & ~FL_FAKECLIENT);
	}
}

/** The robots of the wave cannot end the test. */
void Keep(int bot)
{
	if (Here(bot))
	{
		SetEntProp(bot, Prop_Data, "m_takedamage", 0);
	}
}

bool Fighting()
{
	int resource = FindEntityByClassname(-1, "tf_objective_resource");
	return GameRules_GetRoundState() == RoundState_RoundRunning && resource != -1 && !GetEntProp(resource, Prop_Send, "m_bMannVsMachineBetweenWaves");
}

void StartWave()
{
	FakeClientCommand(g_iScout, "tournament_player_readystate 1");
	FakeClientCommand(g_iSoldier, "tournament_player_readystate 1");
	FindConVar("tf_mvm_min_players_to_start").IntValue = 0;
	GameRules_SetProp("m_bAwaitingReadyRestart", 0);
	GameRules_SetPropFloat("m_flRestartRoundTime", GetGameTime() + 1.0);
}

void Shoot(int bot, const char[] sign, bool press = false)
{
	char want[32], name[64];
	FormatEx(want, sizeof(want), "upgrade_button_%s", sign);
	int button = -1;
	while ((button = FindEntityByClassname(button, "func_button")) != -1)
	{
		GetEntPropString(button, Prop_Data, "m_iName", name, sizeof(name));
		if (StrEqual(name, want, false))
		{
			LogMessage("UPTEST %N %s %s", bot, press ? "presses" : "shoots", want);
			if (press)
			{
				AcceptEntityInput(button, "Use", bot, bot);
				return;
			}
			SDKHooks_TakeDamage(button, bot, bot, 10.0, DMG_BULLET, -1, NULL_VECTOR, NULL_VECTOR, false);
			return;
		}
	}
	Check(false, "the map has no sign %s", want);
}

#include "upgrade-lists-buys.sp"
#include "upgrade-lists-two.sp"
#include "upgrade-lists-lend.sp"

// The driver of contracts-scenes of game/tests/plugin-cost.sh (contracts.sh). Never on a live server. It keeps what a scene
// is about going: the next team contract when one is over, the special robots, the cars. What it asks of the plugins under
// test it asks once a second.
//
//   pct_contract <seconds> <kind>...   one contract after the other, each for so long (0: until it ends); no kind: none
//   pct_guests <number>                special robots of titan-legends that hunt players
//   pct_cars <cars> <people in each>   contracts-vehicles.inc
//   pct_watch                          counts from now, with lines for the log of the scene after 20, 40 and 58 seconds
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdktools>
#undef REQUIRE_PLUGIN
#include <titan/legends>

#define KINDS 4
#define TEST_JUMP 400.0

native bool TitanMissions_ContractRunning(); // titan-missions/contract.sp

char g_sKinds[KINDS][32];
int g_iKinds, g_iKind;
float g_fEach, g_fSwitchAt;
bool g_bAsked; // sm_forcecontract went out a second ago
int g_iStarts, g_iRefused;

int g_iGuests, g_iCars, g_iPeople;
bool g_bGuest[MAXPLAYERS + 1], g_bAt[MAXPLAYERS + 1];
float g_fAt[MAXPLAYERS + 1][3], g_fWalked;
char g_sNoGuest[96];

int g_iClock, g_iWatch;

public Plugin myinfo = { name = "plugin cost: contracts", author = "Titan", description = "", version = "1", url = "https://titan.tf" };

public APLRes AskPluginLoad2(Handle myself, bool late, char[] error, int maxlen)
{
	MarkNativeAsOptional("TitanMissions_ContractRunning");
	return APLRes_Success;
}

public void OnPluginStart()
{
	RegServerCmd("pct_contract", Command_Contract);
	RegServerCmd("pct_guests", Command_Guests);
	RegServerCmd("pct_cars", Command_Cars);
	RegServerCmd("pct_watch", Command_Watch);
	CreateTimer(1.0, Timer_Second, _, TIMER_REPEAT);
}

public void OnMapStart()
{
	g_iKinds = 0;
	g_iGuests = 0;
	g_iCars = 0;
	g_bAsked = false;
	for (int client = 0; client <= MAXPLAYERS; client++)
	{
		g_bGuest[client] = false;
		g_bAt[client] = false;
	}
}

public void OnClientDisconnect(int client)
{
	g_bGuest[client] = false;
	g_bAt[client] = false;
}

public Action Command_Contract(int args)
{
	g_fEach = GetCmdArgFloat(1);
	g_iKinds = 0;
	for (int arg = 2; arg <= args && g_iKinds < KINDS; arg++)
	{
		GetCmdArg(arg, g_sKinds[g_iKinds++], sizeof(g_sKinds[]));
	}
	g_iKind = 0;
	g_bAsked = false;
	if (Running())
	{
		ServerCommand("sm_forcecontract stop");
	}
	return Plugin_Handled;
}

public Action Command_Guests(int args)
{
	g_iGuests = GetCmdArgInt(1);
	g_sNoGuest[0] = '\0';
	for (int client = 1; client <= MaxClients && g_iGuests == 0; client++)
	{
		if (g_bGuest[client])
		{
			TitanLegends_RemoveGuest(client, "the scene is over");
		}
	}
	return Plugin_Handled;
}

public Action Command_Cars(int args)
{
	g_iCars = GetCmdArgInt(1);
	g_iPeople = GetCmdArgInt(2);
	if (g_iCars == 0)
	{
		ServerCommand("pctv_keep 0 0");
	}
	return Plugin_Handled;
}

public Action Command_Watch(int args)
{
	g_iStarts = 0;
	g_iRefused = 0;
	g_fWalked = 0.0;
	ServerCommand("pctm_zero");
	g_iWatch++;
	static const float after[] = { 20.0, 40.0, 58.0 };
	for (int i = 0; i < sizeof(after); i++)
	{
		CreateTimer(after[i], Timer_Say, g_iWatch, TIMER_FLAG_NO_MAPCHANGE);
	}
	return Plugin_Handled;
}

bool Running()
{
	return GetFeatureStatus(FeatureType_Native, "TitanMissions_ContractRunning") == FeatureStatus_Available && TitanMissions_ContractRunning();
}

public Action Timer_Second(Handle timer)
{
	if (g_iKinds > 0)
	{
		KeepContract();
		ServerCommand("pctm_look");
	}
	if (g_iGuests > 0)
	{
		KeepGuests();
	}
	if (g_iCars > 0)
	{
		ServerCommand("pctv_keep %d %d", g_iCars, g_iPeople);
	}
	if (++g_iClock % 10 == 0)
	{
		KeepRound();
	}
	return Plugin_Continue;
}

void KeepContract()
{
	bool runs = Running();
	float now = GetGameTime();
	if (g_bAsked)
	{
		g_bAsked = false;
		if (runs)
		{
			g_iStarts++;
			g_fSwitchAt = now + g_fEach;
		}
		else
		{
			g_iRefused++; // the console says why
			g_iKind = (g_iKind + 1) % g_iKinds;
		}
	}
	if (!runs)
	{
		ServerCommand("sm_forcecontract %s", g_sKinds[g_iKind]);
		g_bAsked = true;
	}
	else if (g_fEach > 0.0 && now >= g_fSwitchAt)
	{
		ServerCommand("sm_forcecontract stop");
		g_iKind = (g_iKind + 1) % g_iKinds;
	}
}

/** One robot a second until all are here, and another for one that is gone. */
void KeepGuests()
{
	static const int classes[] = { 1, 2, 3, 4, 5, 7, 8, 9 }; // all but the Engineer
	if (GetFeatureStatus(FeatureType_Native, "TitanLegends_AddGuest") != FeatureStatus_Available)
	{
		strcopy(g_sNoGuest, sizeof(g_sNoGuest), "titan-legends is not loaded");
		return;
	}
	int count = TitanLegends_GuestCount();
	if (count < g_iGuests)
	{
		TitanLegends_AddGuest(classes[count % sizeof(classes)], 0, g_sNoGuest, sizeof(g_sNoGuest));
	}
	float at[3];
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!g_bGuest[client] || !IsClientInGame(client) || !IsPlayerAlive(client))
		{
			continue;
		}
		GetClientAbsOrigin(client, at);
		float moved = g_bAt[client] ? GetVectorDistance(at, g_fAt[client]) : 0.0;
		g_fWalked += moved < TEST_JUMP ? moved : 0.0;
		g_fAt[client] = at;
		g_bAt[client] = true;
	}
}

/** It takes hits but loses no health, so that all of them hunt all the time. */
public void TitanLegends_OnGuestSpawned(int client, int tag)
{
	if (g_iGuests > 0)
	{
		g_bGuest[client] = true;
		SetEntProp(client, Prop_Data, "m_takedamage", 1);
	}
}

/** Nobody wins the round: that ends contracts and sends the robots away. */
void KeepRound()
{
	char name[64];
	int timer = -1;
	while ((timer = FindEntityByClassname(timer, "team_round_timer")) != -1)
	{
		GetEntPropString(timer, Prop_Data, "m_iName", name, sizeof(name));
		if (StrContains(name, "koth_timer") != -1)
		{
			SetVariantInt(170);
			AcceptEntityInput(timer, "SetTime");
		}
	}
}

public Action Timer_Say(Handle timer, int watch)
{
	if (watch != g_iWatch)
	{
		return Plugin_Stop;
	}
	int alive, guests;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client) && IsPlayerAlive(client))
		{
			alive++;
			guests += g_bGuest[client] ? 1 : 0;
		}
	}
	PrintToServer("PCS adds players: %d here, %d alive, %d entities, a contract %s", GetClientCount(), alive, GetEntityCount(), Running() ? "runs" : "does not run");
	if (g_iKinds > 0)
	{
		PrintToServer("PCS adds starts: %d contracts started, %d refused", g_iStarts, g_iRefused);
		ServerCommand("pctm_count");
	}
	if (g_iCars > 0)
	{
		ServerCommand("pctv_count");
	}
	if (g_iGuests > 0)
	{
		PrintToServer("PCS adds hunters: %d of %d alive, walked %.0f units%s%s", guests, g_iGuests, g_fWalked, g_sNoGuest[0] == '\0' ? "" : ", refused: ", g_sNoGuest);
	}
	return Plugin_Stop;
}

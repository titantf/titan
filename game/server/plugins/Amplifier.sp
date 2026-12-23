// Amplifier: an Engineer who picks it (!amp) builds an Amplifier in place of a Dispenser. It neither heals
// nor gives ammo: teammates near it get crits or mini-crits while it has metal.
// "The Amplifier" 2.x by RainBolt Dash (plugin), Jumento M.D. (idea and model), Naris and FlaminSarge
// (AlliedModders, GPL), the plugin titan's FF2, trade_ and gm_ maps load as plugins/disabled/Amplifier
// (myst's "Titan.TF - The Amplifier" build). Ported to SourceMod 1.12 for MvM and x1000 (titantf/titan#818):
//   - MvM maps: only human RED players can build one and only they get its buff, never robots.
//   - Every map: it buffs its builder's team only (2.x also let disguised enemy spies use it).
//   - MvM maps and x1000 (tf2x1000_enabled 1): amplifier_condition_x1000 (mini-crits) and the Dispenser's
//     own health, so MvM building upgrades and x1000 health stay. Other maps keep 2.x: crits, 216 health.
//   - No model on the server (models/buildables/amplifier_test/): it keeps the Dispenser model.
//   - Dropped: natives, Repair Node, donor-only, translations (English text here), random chance, Wrangler
//     mini-crits, the Frontier Justice revenge crits; the buff runs out on its own (1.1 s, renewed each second).
// Map configs load it: hub map-cfg/load_base.cfg (x1000), freakfortress/vsh_.cfg, chill/trade_.cfg,
// sandbox/gm_.cfg; mvm map-cfg/unload_gamemodes.cfg. setup.sh puts it in plugins/disabled.
#pragma semicolon 1
#pragma newdecls required
#include <sourcemod>
#include <sdktools>
#include <tf2>
#include <tf2_stocks>
#include <titan/common/tag>

#define MODEL_MDL  "models/buildables/amplifier_test/amplifier.mdl"
#define MODEL      "models/buildables/amplifier_test/amplifier"
#define GIBS       "models/buildables/amplifier_test/gibs/amp_gib"
#define MATERIALS  "materials/models/buildables/amplifier_test/amplifier"
#define MAX_EDICTS 2048
#define DEADRINGER 32

public Plugin myinfo =
{
	name        = "The Amplifier",
	author      = "RainBolt Dash, Jumento M.D., Naris, FlaminSarge; Titan port",
	description = "Engineers build an Amplifier in place of a Dispenser: crits or mini-crits for teammates near it",
	version     = "2.6",
	url         = "https://titan.tf"
};

char MODEL_EXT[][] = {".mdl", ".dx80.vtx", ".dx90.vtx", ".sw.vtx", ".vvd", ".phy"};
char SKINS[][] = {"", "_blue", "_anim", "_anim_blue", "_anim2", "_anim2_blue", "_holo", "_holo_blue", "_bolt", "_radar"};
char BUILDINGS[][] = {"Dispenser", "Amplifier"};
char TELEPORTED[][] = {"teleported_red", "teleported_blue"};   // by TeamSkin
char GLOW[][] = {"soldierbuff_red_buffed", "soldierbuff_blue_buffed"};

ConVar g_cvCondition;
ConVar g_cvConditionX1000;
ConVar g_cvDistance;
ConVar g_cvRegen;
ConVar g_cvMax;
ConVar g_cvMetal;
ConVar g_cvHealth;
ConVar g_cvParticle;
ConVar g_cvAnnounce;

ArrayList g_hAmps;          // entity references of the Amplifiers
bool g_bOn[MAX_EDICTS];     // built and working
bool g_bModel;              // the model is on this server
bool g_bLogged;
int g_iBeam;
int g_iHalo;
int g_iTick;

bool g_bWants[MAXPLAYERS + 1];
int g_iAssists[MAXPLAYERS + 1];
int g_iBuffAmp[MAXPLAYERS + 1];     // reference of the Amplifier that buffed the player last
int g_iBuffTick[MAXPLAYERS + 1];
int g_iParticle[MAXPLAYERS + 1];

#include "Amplifier/menu.sp"
#include "Amplifier/content.sp"

public void OnPluginStart()
{
	g_cvCondition = CreateConVar("amplifier_condition", "33", "Condition the Amplifier gives (11 crits, 16 mini-crits, 33 crits), maps without MvM or x1000", 0, true, 0.0);
	g_cvConditionX1000 = CreateConVar("amplifier_condition_x1000", "16", "Condition the Amplifier gives on MvM maps and while tf2x1000_enabled is 1", 0, true, 0.0);
	g_cvDistance = CreateConVar("amplifier_distance", "200.0", "Distance the Amplifier reaches", 0, true, 0.0);
	g_cvRegen = CreateConVar("amplifier_regeneration", "15", "Metal the Amplifier gets back each second", 0, true, 0.0);
	g_cvMax = CreateConVar("amplifier_max", "400", "Metal an Amplifier holds", 0, true, 1.0);
	g_cvMetal = CreateConVar("amplifier_metal", "5", "Metal one buffed teammate costs each second", 0, true, 0.0);
	g_cvHealth = CreateConVar("amplifier_health", "216", "Amplifier health on maps without MvM or x1000 (0: the Dispenser's)", 0, true, 0.0);
	g_cvParticle = CreateConVar("amplifier_particle", "1", "Buff glow on players given crits", 0, true, 0.0, true, 1.0);
	g_cvAnnounce = CreateConVar("amplifier_announce", "150", "Seconds between the !amp tip to Engineers (0: off), read at map start", 0, true, 0.0);

	g_hAmps = new ArrayList();
	HookEvent("player_builtobject", OnBuilt);
	HookEvent("player_death", OnDeath);
	RegConsoleCmd("sm_amp", Cmd_Amp, "Choose your second building: Dispenser or Amplifier");
	RegConsoleCmd("sm_amplifier", Cmd_Amp, "Choose your second building: Dispenser or Amplifier");
	for (int c = 1; c <= MaxClients; c++)
	{
		ResetClient(c);
	}
	CreateTimer(1.0, Timer_Amps, _, TIMER_REPEAT);
}

public void OnMapStart()
{
	g_hAmps.Clear();
	for (int i = 0; i < MAX_EDICTS; i++)
	{
		g_bOn[i] = false;
	}
	for (int c = 1; c <= MaxClients; c++)
	{
		g_iParticle[c] = INVALID_ENT_REFERENCE;
		g_iBuffAmp[c] = INVALID_ENT_REFERENCE;
	}
	g_iBeam = PrecacheModel("materials/sprites/laser.vmt");
	g_iHalo = PrecacheModel("materials/sprites/halo01.vmt");
	g_bModel = FileExists(MODEL_MDL, true);
	if (g_bModel)
	{
		AddDownloads();
	}
	g_bLogged = false;
	float every = g_cvAnnounce.FloatValue;
	if (every > 0.0)
	{
		CreateTimer(every, Timer_Announce, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	}
}

public void OnClientDisconnect(int client)
{
	DropParticle(client);
	ResetClient(client);
}

void ResetClient(int client)
{
	g_bWants[client] = false;
	g_iAssists[client] = 0;
	g_iBuffAmp[client] = INVALID_ENT_REFERENCE;
	g_iBuffTick[client] = -10;
	g_iParticle[client] = INVALID_ENT_REFERENCE;
}

bool IsMvM()
{
	return GameRules_GetProp("m_bPlayingMannVsMachine") != 0;
}

bool X1000On()
{
	ConVar cv = FindConVar("tf2x1000_enabled");
	return cv != null && cv.BoolValue;
}

// MvM maps and x1000: mini-crits and the Dispenser's own health.
bool Tuned()
{
	return IsMvM() || X1000On();
}

TFCond Condition()
{
	return view_as<TFCond>(Tuned() ? g_cvConditionX1000.IntValue : g_cvCondition.IntValue);
}

bool IsCrit(TFCond cond)
{
	switch (view_as<int>(cond))
	{
		case 11, 33, 34, 35, 37, 38, 39, 40:
		{
			return true;
		}
	}
	return false;
}

// MvM: human RED players only; robots never build or get one.
bool MayBuild(int client)
{
	return !IsMvM() || (!IsFakeClient(client) && GetClientTeam(client) == view_as<int>(TFTeam_Red));
}

public void OnBuilt(Event event, const char[] name, bool dontBroadcast)
{
	int ent = event.GetInt("index");
	if (ent <= MaxClients || ent >= MAX_EDICTS || !IsValidEntity(ent))
	{
		return;
	}
	char cls[32];
	GetEntityClassname(ent, cls, sizeof(cls));
	if (!StrEqual(cls, "obj_dispenser"))
	{
		return;
	}
	int ref = EntIndexToEntRef(ent);
	int at = g_hAmps.FindValue(ref);
	int builder = GetEntPropEnt(ent, Prop_Send, "m_hBuilder");
	g_bOn[ent] = false;
	if (builder < 1 || builder > MaxClients || !IsClientInGame(builder) || !g_bWants[builder] || !MayBuild(builder))
	{
		if (at != -1)   // an Amplifier put down again as a Dispenser
		{
			g_hAmps.Erase(at);
			SetEntProp(ent, Prop_Send, "m_bDisabled", 0);
		}
		return;
	}
	if (at == -1)
	{
		g_hAmps.Push(ref);
	}
	SetEntProp(ent, Prop_Send, "m_bDisabled", 1);
	if (g_bModel)
	{
		SetEntityModel(ent, MODEL_MDL);
		SetEntProp(ent, Prop_Send, "m_nSkin", TeamSkin(ent) + 2);
	}
	CreateTimer(0.2, Timer_Finish, ref, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
}

int TeamSkin(int ent)
{
	return GetEntProp(ent, Prop_Send, "m_iTeamNum") == view_as<int>(TFTeam_Blue) ? 1 : 0;
}

// Built: the Amplifier turns on.
public Action Timer_Finish(Handle timer, int ref)
{
	int ent = EntRefToEntIndex(ref);
	if (ent == INVALID_ENT_REFERENCE || g_hAmps.FindValue(ref) == -1)
	{
		return Plugin_Stop;
	}
	if (GetEntPropFloat(ent, Prop_Send, "m_flPercentageConstructed") < 1.0 || GetEntProp(ent, Prop_Send, "m_bBuilding") != 0)
	{
		return Plugin_Continue;
	}
	g_bOn[ent] = true;
	SetEntProp(ent, Prop_Send, "m_iUpgradeLevel", 1);
	if (g_bModel)
	{
		SetEntityModel(ent, MODEL_MDL);
		SetEntProp(ent, Prop_Send, "m_nSkin", TeamSkin(ent));
	}
	int health = g_cvHealth.IntValue;
	if (!Tuned() && health > 0)
	{
		SetEntProp(ent, Prop_Send, "m_iMaxHealth", health);
		SetVariantInt(GetEntProp(ent, Prop_Send, "m_iHealth") - health);
		AcceptEntityInput(ent, "RemoveHealth");
	}
	Particle(ent, TELEPORTED[TeamSkin(ent)], 2.0);
	return Plugin_Stop;
}

// Every second: metal, the buff for teammates near each Amplifier, its ring.
public Action Timer_Amps(Handle timer)
{
	if (!g_bLogged)
	{
		g_bLogged = true;
		LogState();
	}
	g_iTick++;
	if (g_hAmps.Length > 0)
	{
		bool mvm = IsMvM();
		TFCond cond = Condition();
		for (int i = g_hAmps.Length - 1; i >= 0; i--)
		{
			int amp = EntRefToEntIndex(g_hAmps.Get(i));
			if (amp == INVALID_ENT_REFERENCE)
			{
				g_hAmps.Erase(i);
			}
			else if (g_bOn[amp] && GetEntProp(amp, Prop_Send, "m_bHasSapper") == 0 && GetEntProp(amp, Prop_Send, "m_bCarried") == 0)
			{
				RunAmp(amp, cond, mvm);
			}
		}
	}
	for (int c = 1; c <= MaxClients; c++)
	{
		if (g_iBuffTick[c] != g_iTick)
		{
			DropParticle(c);
		}
	}
	return Plugin_Continue;
}

void RunAmp(int amp, TFCond cond, bool mvm)
{
	KeepAmp(amp);
	int cap = g_cvMax.IntValue;
	int cost = g_cvMetal.IntValue;
	int metal = GetEntProp(amp, Prop_Send, "m_iAmmoMetal") + g_cvRegen.IntValue;
	int upgrade = GetEntProp(amp, Prop_Send, "m_iUpgradeMetal");   // wrench hits fill it up
	if (upgrade > 0)
	{
		metal += upgrade * cap / 200;
		SetEntProp(amp, Prop_Send, "m_iUpgradeMetal", 0);
	}
	if (metal > cap)
	{
		metal = cap;
	}
	int team = GetEntProp(amp, Prop_Send, "m_iTeamNum");
	float pos[3];
	float at[3];
	GetEntPropVector(amp, Prop_Data, "m_vecAbsOrigin", pos);
	float reach = g_cvDistance.FloatValue;
	int ref = EntIndexToEntRef(amp);
	for (int c = 1; c <= MaxClients && metal >= cost; c++)
	{
		if (!IsClientInGame(c) || !IsPlayerAlive(c) || GetClientTeam(c) != team || g_iBuffTick[c] == g_iTick || (mvm && IsFakeClient(c)))
		{
			continue;
		}
		GetClientAbsOrigin(c, at);
		if (GetVectorDistance(pos, at) > reach)
		{
			continue;
		}
		Buff(c, cond, team);
		g_iBuffAmp[c] = ref;
		g_iBuffTick[c] = g_iTick;
		metal -= cost;
	}
	SetEntProp(amp, Prop_Send, "m_iAmmoMetal", metal);
	if (metal < cost)
	{
		return;
	}
	int color[4] = {255, 75, 75, 255};
	if (team == view_as<int>(TFTeam_Blue))
	{
		color[0] = 75;
		color[2] = 255;
	}
	if (cost > 0 && metal < 255)
	{
		color[3] = metal;
	}
	pos[2] += 90.0;
	TE_SetupBeamRingPoint(pos, 10.0, reach + 100.1, g_iBeam, g_iHalo, 0, 15, 3.0, 5.0, 0.0, color, 3, 0);
	TE_SendToAll();
}

// The game may upgrade it or reset its model (an x1000 wrench hit): it stays a level 1 Amplifier.
void KeepAmp(int amp)
{
	if (GetEntProp(amp, Prop_Send, "m_bDisabled") == 0)
	{
		SetEntProp(amp, Prop_Send, "m_bDisabled", 1);
	}
	if (GetEntProp(amp, Prop_Send, "m_iUpgradeLevel") != 1)
	{
		SetEntProp(amp, Prop_Send, "m_iUpgradeLevel", 1);
	}
	if (g_bModel)
	{
		char model[PLATFORM_MAX_PATH];
		GetEntPropString(amp, Prop_Data, "m_ModelName", model, sizeof(model));
		if (!StrEqual(model, MODEL_MDL))
		{
			SetEntityModel(amp, MODEL_MDL);
			SetEntProp(amp, Prop_Send, "m_nSkin", TeamSkin(amp));
		}
	}
}

// 1.1 s, renewed each second: it runs out on its own, so a Buff Banner or crit candy is never taken away.
void Buff(int client, TFCond cond, int team)
{
	TF2_AddCondition(client, cond, 1.1);
	if (IsCrit(cond) && g_cvParticle.BoolValue && EntRefToEntIndex(g_iParticle[client]) == INVALID_ENT_REFERENCE)
	{
		int p = Particle(client, GLOW[team == view_as<int>(TFTeam_Blue) ? 1 : 0], 0.0);
		g_iParticle[client] = p == -1 ? INVALID_ENT_REFERENCE : EntIndexToEntRef(p);
	}
}

// A kill by a buffed player: every 4th is a point for the Amplifier's builder (2.x).
public void OnDeath(Event event, const char[] name, bool dontBroadcast)
{
	int attacker = GetClientOfUserId(event.GetInt("attacker"));
	if (attacker < 1 || attacker == GetClientOfUserId(event.GetInt("userid")) || (event.GetInt("death_flags") & DEADRINGER) != 0
		|| g_iBuffTick[attacker] < g_iTick - 1)
	{
		return;
	}
	int amp = EntRefToEntIndex(g_iBuffAmp[attacker]);
	if (amp == INVALID_ENT_REFERENCE)
	{
		return;
	}
	int builder = GetEntPropEnt(amp, Prop_Send, "m_hBuilder");
	if (builder < 1 || builder > MaxClients || builder == attacker || !IsClientInGame(builder) || ++g_iAssists[builder] < 4)
	{
		return;
	}
	g_iAssists[builder] = 0;
	Event score = CreateEvent("player_escort_score", true);
	if (score != null)
	{
		score.SetInt("player", builder);
		score.SetInt("points", 1);
		score.Fire();
	}
}

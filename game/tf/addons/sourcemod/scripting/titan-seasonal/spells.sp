// titan-seasonal: Halloween spells (legacy titan/event/halloween/spell/function.sp).
// Every 20 s in Halloween (MvM, Attack on Teufort, cp_orange, Hightower) each
// living human's spellbook gets a random spell with 1–5 charges (rare
// spells 1 in 36). Every 3–5 min, on those maps with ≥ 4 players, rare spell
// pickups appear at up to three spots from the shared spot finder (#948)
// after a short show: only spots saved this map, never two close together (#129);
// `sm_spawnspells` (root) spawns one where you stand. Touching one plays the
// rolling sound of the content pack to that player (#132).

#define MINPLAYERS_RARESPELL 4
#define RARESPELL_MIN_SPACING 256.0
#define RARESPELL_ROLL_SOUND "bowling/roll.wav" // in configs/titan/content-pack.txt
#define RARESPELL_ROLL_SECONDS 3.0              // a touch repeats every tick: once per player in this time

static const char g_sSpellNames[][] =
{
	"Fire Ball", "Swarm of Bats", "Overheal", "Pumpkin MIRV", "Blast Jump", "Invisibility", "Shadow Leap",
	"Ball O' Lightning", "Minify", "Meteor Shower", "Summon MONOCULUS", "Skeleton Horde"
};

float g_flRareSpellPos[3][3];
bool g_bRareSpellPosSet[3];
static float s_flRollSound[MAXPLAYERS + 1]; // game time of the last rolling sound

void Spells_Init()
{
	RegAdminCmd("sm_spawnspells", Command_SpawnRareSpells, ADMFLAG_CHEATS, "Spawn rare spells where you stand");
}

void Spells_OnMapStart()
{
	for (int i = 0; i < 3; i++)
	{
		g_flRareSpellPos[i][0] = 0.0;
		g_flRareSpellPos[i][1] = 0.0;
		g_flRareSpellPos[i][2] = 0.0;
		g_bRareSpellPosSet[i] = false;
	}
	for (int client = 1; client <= MaxClients; client++)
	{
		s_flRollSound[client] = -RARESPELL_ROLL_SECONDS; // the game time starts again on a new map
	}
	PrecacheSound(RARESPELL_ROLL_SOUND, true);
	PrecacheSound("player/taunt_medic_heroic.wav", true);
	PrecacheSound("misc/halloween/gotohell.wav", true);
	PrecacheSound("misc/halloween/strongman_bell_01.wav", true);
	PrecacheSound("misc/halloween/skeleton_break.wav", true);
	CreateTimer(20.0, Timer_HalloweenSpells, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	CreateTimer(GetRandomFloat(30.0, 40.0), Timer_SaveRareSpellPositions, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	CreateTimer(GetRandomFloat(180.0, 300.0), Timer_SpawnRareSpells, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
}

bool Spells_MapAllowed()
{
	return Seasonal_IsMvM() || Seasonal_MapContains("cp_orange_") || Seasonal_MapContains("plr_hightower")
		|| Seasonal_MapContains("plr_highertower") || Seasonal_MapContains("plr_2xhighertower");
}

public Action Timer_HalloweenSpells(Handle timer)
{
	if (Seasonal_NoSpawnMode() || !Holiday_Active(Holiday_Halloween) || !Spells_MapAllowed())
	{
		return Plugin_Continue;
	}
	int book = -1;
	while ((book = FindEntityByClassname(book, "tf_weapon_spellbook")) != -1)
	{
		int owner = GetEntPropEnt(book, Prop_Send, "m_hOwnerEntity");
		if (!Seasonal_IsHuman(owner) || !IsPlayerAlive(owner))
		{
			continue;
		}
		int charges = GetRandomInt(1, 5);
		// Legacy odds: 7 common spells and Minify 1 in 9 each, the 4 rare spells share the last 1 in 9.
		static const int rare[] = { 7, 9, 10, 11 };
		int pick = GetRandomInt(1, 9);
		int spell = pick <= 7 ? pick - 1 : (pick == 8 ? 8 : rare[GetRandomInt(0, 3)]);
		SetEntProp(book, Prop_Send, "m_iSelectedSpellIndex", spell);
		SetEntProp(book, Prop_Send, "m_iSpellCharges", charges);
		if (!Seasonal_IsMachineAttacks())
		{
			SetHudTextParams(-1.0, 0.65, 6.0, 255, 255, 255, 255);
			ShowSyncHudText(owner, g_hEventHud, "New Spell: %s (x%d)", g_sSpellNames[spell], charges);
		}
	}
	return Plugin_Continue;
}

/** Rare spells come on this map today. */
bool Spells_RareAllowed()
{
	return !Seasonal_NoSpawnMode() && Holiday_Active(Holiday_Halloween) && Spells_MapAllowed();
}

public Action Timer_SaveRareSpellPositions(Handle timer)
{
	if (!Spells_RareAllowed())
	{
		return Plugin_Continue; // a search costs milliseconds and nothing would use the spots (#2204)
	}
	// Spots from the shared spot finder (#948), kept apart from each other.
	int found = Seasonal_SaveSpots(g_flRareSpellPos, sizeof(g_flRareSpellPos));
	for (int i = 0; i < found; i++)
	{
		g_bRareSpellPosSet[i] = true;
	}
	return Plugin_Continue;
}

public Action Command_SpawnRareSpells(int client, int args)
{
	if (client == 0)
	{
		Seasonal_Reply(client, "This command can only be run by players.");
		return Plugin_Handled;
	}
	if (Seasonal_NoSpawnMode())
	{
		Seasonal_Reply(client, "Rare spells cannot come in this mode.");
		return Plugin_Handled;
	}
	float pos[3];
	GetClientAbsOrigin(client, pos);
	Spells_StartShow();
	Spells_CreateRare(pos);
	LogAction(client, -1, "\"%L\" spawned rare spells", client);
	return Plugin_Handled;
}

public Action Timer_SpawnRareSpells(Handle timer)
{
	if (!Spells_RareAllowed() || Seasonal_HumanCount() < MINPLAYERS_RARESPELL)
	{
		return Plugin_Continue;
	}
	// The first saved spot always, each other one half the time; never an
	// unsaved slot (that is the map centre) and never one close to a spot
	// already picked (the pickups would stack).
	int picked[3];
	int count = 0;
	for (int i = 0; i < 3; i++)
	{
		if (!g_bRareSpellPosSet[i] || (count > 0 && GetRandomInt(1, 2) == 1) || Spells_NearPicked(i, picked, count))
		{
			continue;
		}
		picked[count++] = i;
	}
	if (count == 0)
	{
		return Plugin_Continue;
	}
	Spells_StartShow();
	for (int i = 0; i < count; i++)
	{
		Spells_CreateRare(g_flRareSpellPos[picked[i]]);
	}
	return Plugin_Continue;
}

bool Spells_NearPicked(int slot, const int[] picked, int count)
{
	for (int i = 0; i < count; i++)
	{
		if (GetVectorDistance(g_flRareSpellPos[slot], g_flRareSpellPos[picked[i]]) < RARESPELL_MIN_SPACING)
		{
			return true;
		}
	}
	return false;
}

void Spells_StartShow()
{
	Seasonal_HudAll(238, 130, 238, "A RARE SPELL IS SPAWNING...");
	char sound[PLATFORM_MAX_PATH];
	Format(sound, sizeof(sound), "vo/halloween_merasmus/sf14_merasmus_effect_incoming_0%d.mp3", GetRandomInt(1, 5));
	PrecacheSound(sound);
	EmitSoundToAll(sound);
	CreateTimer(2.5, Timer_RareSpellLoading, _, TIMER_FLAG_NO_MAPCHANGE);
}

public Action Timer_RareSpellLoading(Handle timer)
{
	EmitSoundToAll("player/taunt_medic_heroic.wav");
	CreateTimer(4.0, Timer_RareSpellTeleport, _, TIMER_FLAG_NO_MAPCHANGE);
	return Plugin_Stop;
}

public Action Timer_RareSpellTeleport(Handle timer)
{
	EmitSoundToAll("misc/halloween/gotohell.wav");
	CreateTimer(2.5, Timer_RareSpellSound, _, TIMER_FLAG_NO_MAPCHANGE);
	return Plugin_Stop;
}

public Action Timer_RareSpellSound(Handle timer)
{
	EmitSoundToAll("misc/halloween/strongman_bell_01.wav");
	EmitSoundToAll("misc/halloween/skeleton_break.wav");
	return Plugin_Stop;
}

void Spells_CreateRare(const float pos[3])
{
	Titan_CreateParticleAt("utaunt_arcane_purple_parent", pos, 10.0);
	Titan_CreateParticleAt("teleported_mvm_bot", pos, 10.0);
	DataPack pack = new DataPack();
	pack.WriteFloat(pos[0]);
	pack.WriteFloat(pos[1]);
	pack.WriteFloat(pos[2]);
	CreateTimer(9.0, Timer_CreateRareSpell, pack, TIMER_FLAG_NO_MAPCHANGE | TIMER_DATA_HNDL_CLOSE);
}

public Action Timer_CreateRareSpell(Handle timer, DataPack pack)
{
	if (!Titan_CanSpawnEntity())
	{
		return Plugin_Stop;
	}
	pack.Reset();
	float pos[3];
	pos[0] = pack.ReadFloat();
	pos[1] = pack.ReadFloat();
	pos[2] = pack.ReadFloat();
	Titan_CreateParticleAt("eyeboss_tp_vortex", pos, 3.0);
	int spell = CreateEntityByName("tf_spell_pickup");
	if (spell > MaxClients)
	{
		DispatchKeyValue(spell, "tier", "1");
		// The place comes first: TF2 deletes a pickup that has no floor under it while it spawns.
		DispatchKeyValueVector(spell, "origin", pos);
		DispatchSpawn(spell);
		if ((GetEntProp(spell, Prop_Data, "m_iEFlags") & (1 << 0)) != 0) // EFL_KILLME: deleted while it spawned
		{
			return Plugin_Stop;
		}
		TeleportEntity(spell, pos, NULL_VECTOR, NULL_VECTOR);
		Titan_AttachParticle(spell, "utaunt_arcane_purple_parent");
		SDKHook(spell, SDKHook_Touch, Spells_OnRareTouch);
	}
	return Plugin_Stop;
}

/** The rolling sound for the player at the pickup; TF2 then gives the spell itself. */
public Action Spells_OnRareTouch(int spell, int client)
{
	if (!Seasonal_IsHuman(client) || !IsPlayerAlive(client) || GetGameTime() - s_flRollSound[client] < RARESPELL_ROLL_SECONDS)
	{
		return Plugin_Continue;
	}
	s_flRollSound[client] = GetGameTime();
	EmitSoundToClient(client, RARESPELL_ROLL_SOUND);
	return Plugin_Continue;
}

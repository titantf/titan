// titan-seasonal: Halloween spells (legacy titan/event/halloween/spell/function.sp).
// Every 20 s in Halloween (MvM, Attack on Teufort, cp_orange, Hightower) each
// living human's spellbook gets a random spell with 1–5 charges (rare
// spells 1 in 36). Every 3–5 min, with ≥ 4 players, rare spell pickups
// appear at up to three remembered player positions after a short show;
// `sm_spawnspells` (root) spawns them where you stand.

#define MINPLAYERS_RARESPELL 4

static const char g_sSpellNames[][] =
{
	"Fire Ball", "Swarm of Bats", "Overheal", "Pumpkin MIRV", "Blast Jump", "Invisibility", "Shadow Leap",
	"Ball O' Lightning", "Minify", "Meteor Shower", "Summon MONOCULUS", "Skeleton Horde"
};

float g_flRareSpellPos[3][3];

void Spells_Init()
{
	RegAdminCmd("sm_spawnspells", Command_SpawnRareSpells, ADMFLAG_ROOT, "Spawn rare spells where you stand");
}

void Spells_OnMapStart()
{
	for (int i = 0; i < 3; i++)
	{
		g_flRareSpellPos[i][0] = 0.0;
		g_flRareSpellPos[i][1] = 0.0;
		g_flRareSpellPos[i][2] = 0.0;
	}
	PrecacheSound("player/taunt_medic_heroic.wav", true);
	PrecacheSound("misc/halloween/gotohell.wav", true);
	PrecacheSound("misc/halloween/strongman_bell_01.wav", true);
	PrecacheSound("misc/halloween/skeleton_break.wav", true);
	CreateTimer(20.0, Timer_HalloweenSpells, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	CreateTimer(GetRandomFloat(30.0, 40.0), Timer_SaveRareSpellPositions, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	CreateTimer(GetRandomFloat(180.0, 300.0), Timer_SpawnRareSpells, false, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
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

public Action Timer_SaveRareSpellPositions(Handle timer)
{
	for (int i = 0; i < 3; i++)
	{
		Seasonal_SavePosition(g_flRareSpellPos[i], true);
	}
	return Plugin_Continue;
}

public Action Command_SpawnRareSpells(int client, int args)
{
	if (client > 0)
	{
		GetClientAbsOrigin(client, g_flRareSpellPos[0]);
		CreateTimer(0.1, Timer_SpawnRareSpells, true, TIMER_FLAG_NO_MAPCHANGE);
	}
	return Plugin_Handled;
}

public Action Timer_SpawnRareSpells(Handle timer, any data)
{
	bool ignorePlayers = view_as<bool>(data);
	if (Seasonal_NoSpawnMode())
	{
		return Plugin_Continue;
	}
	if (!ignorePlayers && !(Holiday_Active(Holiday_Halloween) && Seasonal_HumanCount() >= MINPLAYERS_RARESPELL))
	{
		return Plugin_Continue;
	}
	Seasonal_HudAll(238, 130, 238, "A RARE SPELL IS SPAWNING...");
	Spells_CreateRare(g_flRareSpellPos[0]);
	if (GetRandomInt(1, 2) == 2)
	{
		Spells_CreateRare(g_flRareSpellPos[1]);
	}
	if (GetRandomInt(1, 2) == 2)
	{
		Spells_CreateRare(g_flRareSpellPos[2]);
	}
	char sound[PLATFORM_MAX_PATH];
	Format(sound, sizeof(sound), "vo/halloween_merasmus/sf14_merasmus_effect_incoming_0%d.mp3", GetRandomInt(1, 5));
	PrecacheSound(sound);
	EmitSoundToAll(sound);
	CreateTimer(2.5, Timer_RareSpellLoading, _, TIMER_FLAG_NO_MAPCHANGE);
	return Plugin_Continue;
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
		DispatchSpawn(spell);
		TeleportEntity(spell, pos, NULL_VECTOR, NULL_VECTOR);
		Titan_AttachParticle(spell, "utaunt_arcane_purple_parent");
	}
	return Plugin_Stop;
}

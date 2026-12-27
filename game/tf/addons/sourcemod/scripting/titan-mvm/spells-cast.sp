// titan-mvm: casting the spell a defender picked up from a robot (#883, spells.sp), with TF2's
// action key (+use_action_slot_item) or !spell. Fireball, Swarm of Bats, Meteor Shower and Ball o'
// Lightning are TF2's own spell projectiles, thrown without a spellbook; Healing Aura and
// Invisibility need no entity.
//
// While a defender holds a spell the action key casts it and does not use the canteen. The same key
// picks up a dropped weapon (titan-robotweapons), so the cast waits a moment and gives way when the
// player's weapons changed.
//
// TF2's spell damage is made for 300 health: for SPELLS_HIT_SECONDS after a cast each hit takes at
// least a share of the target's max health (Spells_HitPercent times titan_mvm_spells_damage).
// Robots and tanks carry the damage hook only in that time.

#include <titan/spell-throw>

#define SPELLS_KEY_SECTION "+use_action_slot_item_server"
#define SPELLS_KEY_WAIT 0.15
#define SPELLS_HIT_SECONDS 12.0
#define SPELLS_HEAL_RANGE 450.0
#define SPELLS_HEAL_PERCENT 50.0
#define SPELLS_INVIS_SECONDS 8.0

static ConVar g_cvSpellsDamage;
static bool g_bSpellsWait[MAXPLAYERS + 1];       // the key is down, the cast waits
static int g_iSpellsWeapons[MAXPLAYERS + 1][3];  // the player's weapons at the key press
static int g_iSpellsCast[MAXPLAYERS + 1];        // the last spell cast
static float g_fSpellsHitEnds[MAXPLAYERS + 1];   // its hits count until then
static bool g_bSpellsHooked;                     // robots and tanks have the damage hook

void SpellsCast_Init()
{
	g_cvSpellsDamage = CreateConVar("titan_mvm_spells_damage", "1.0", "Scale of the share of its max health a robot or tank loses at least per spell hit (0 keeps TF2's own damage)", _, true, 0.0, true, 10.0);
}

void SpellsCast_Precache()
{
	char sound[PLATFORM_MAX_PATH];
	for (int spell = 0; spell < SPELLS_COUNT; spell++)
	{
		SpellsCast_Sound(spell, sound, sizeof(sound));
		PrecacheSound(sound);
	}
}

static void SpellsCast_Sound(int spell, char[] out, int maxlen)
{
	switch (spell)
	{
		case SPELLS_BATS: strcopy(out, maxlen, "misc/halloween/spell_bat_cast.wav");
		case SPELLS_HEAL: strcopy(out, maxlen, "misc/halloween/spell_overheal.wav");
		case SPELLS_INVIS: strcopy(out, maxlen, "misc/halloween/spell_stealth.wav");
		case SPELLS_METEOR: strcopy(out, maxlen, "misc/halloween/spell_meteor_cast.wav");
		case SPELLS_LIGHTNING: strcopy(out, maxlen, "misc/halloween/spell_lightning_ball_cast.wav");
		default: strcopy(out, maxlen, "misc/halloween/spell_fireball_cast.wav");
	}
}

void SpellsCast_Forget(int client)
{
	g_bSpellsWait[client] = false;
	g_fSpellsHitEnds[client] = 0.0;
}

void SpellsCast_Reset()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		SpellsCast_Forget(client);
	}
	SpellsCast_Unhook();
}

// ---- the key and the command ----

/** A client command by its key section. True: the action key casts a spell, TF2 does not get it. */
bool Spells_OnCommand(int client, const char[] section)
{
	if (client < 1 || client > MaxClients || Spells_Held(client) == SPELLS_NONE || !StrEqual(section, SPELLS_KEY_SECTION, false)
		|| !Extras_IsLiveDefender(client) || !Spells_Active())
	{
		return false;
	}
	if (!g_bSpellsWait[client])
	{
		g_bSpellsWait[client] = true;
		SpellsCast_ReadWeapons(client, g_iSpellsWeapons[client]);
		CreateTimer(SPELLS_KEY_WAIT, Timer_SpellsKey, GetClientUserId(client), TIMER_FLAG_NO_MAPCHANGE);
	}
	return true;
}

static void SpellsCast_ReadWeapons(int client, int weapons[3])
{
	for (int slot = 0; slot < sizeof(weapons); slot++)
	{
		weapons[slot] = GetPlayerWeaponSlot(client, slot);
	}
}

public Action Timer_SpellsKey(Handle timer, any userId)
{
	int client = GetClientOfUserId(userId);
	if (client == 0 || !g_bSpellsWait[client])
	{
		return Plugin_Stop;
	}
	g_bSpellsWait[client] = false;
	if (!Extras_IsLiveDefender(client))
	{
		return Plugin_Stop;
	}
	int weapons[3];
	SpellsCast_ReadWeapons(client, weapons);
	for (int slot = 0; slot < sizeof(weapons); slot++)
	{
		if (weapons[slot] != g_iSpellsWeapons[client][slot])
		{
			return Plugin_Stop; // the key picked up a weapon
		}
	}
	SpellsCast_Cast(client);
	return Plugin_Stop;
}

public Action Command_Spell(int client, int args)
{
	if (!Mvm_IsHuman(client))
	{
		ReplyToCommand(client, "[titan-mvm] Players cast their spell in game.");
		return Plugin_Handled;
	}
	if (!Spells_Active())
	{
		Titan_PrintToChat(client, "Robots do not drop spells on this map.");
	}
	else if (Spells_Held(client) == SPELLS_NONE)
	{
		Titan_PrintToChat(client, "You hold no spell. Robots drop a spell book now and then during a wave.");
	}
	else if (!Extras_IsLiveDefender(client))
	{
		Titan_PrintToChat(client, "You can cast your spell once you are back in the fight.");
	}
	else
	{
		SpellsCast_Cast(client);
	}
	return Plugin_Handled;
}

// ---- casting ----

static void SpellsCast_Cast(int client)
{
	int spell = Spells_Held(client);
	if (spell == SPELLS_NONE || !Spells_Active())
	{
		return;
	}
	switch (spell)
	{
		case SPELLS_HEAL:
		{
			SpellsCast_Heal(client);
		}
		case SPELLS_INVIS:
		{
			TF2_AddCondition(client, TFCond_StealthedUserBuffFade, SPELLS_INVIS_SECONDS);
		}
		default:
		{
			if (!SpellsCast_Throw(client, spell))
			{
				Titan_PrintToChat(client, "The server is too full for a spell right now. You keep it, try again in a moment.");
				return;
			}
			g_iSpellsCast[client] = spell;
			g_fSpellsHitEnds[client] = GetGameTime() + SPELLS_HIT_SECONDS;
			SpellsCast_Hook();
		}
	}
	Spells_Use(client);
	char sound[PLATFORM_MAX_PATH];
	SpellsCast_Sound(spell, sound, sizeof(sound));
	EmitSoundToAll(sound, client);
}

/** Heals every living defender near the caster, the caster too. */
static void SpellsCast_Heal(int caster)
{
	float from[3], at[3];
	GetClientAbsOrigin(caster, from);
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!Extras_IsLiveDefender(client))
		{
			continue;
		}
		GetClientAbsOrigin(client, at);
		if (GetVectorDistance(from, at) <= SPELLS_HEAL_RANGE)
		{
			Extras_HealPercent(client, SPELLS_HEAL_PERCENT);
			TF2_AddCondition(client, TFCond_HalloweenQuickHeal, 1.0, caster);
		}
	}
}

/** One of TF2's spell projectiles from the caster's eyes. False when there is no room for it. */
static bool SpellsCast_Throw(int client, int spell)
{
	static const char classes[SPELLS_COUNT][] =
	{
		"tf_projectile_spellfireball", "tf_projectile_spellbats", "", "", "tf_projectile_spellmeteorshower", "tf_projectile_lightningorb"
	};
	return Titan_CanSpawnEntity()
		&& Titan_ThrowSpell(client, classes[spell], spell == SPELLS_LIGHTNING ? TITAN_SPELL_ORB_SPEED : TITAN_SPELL_SPEED);
}

// ---- damage ----

/** Every robot and tank takes our spell damage until the last cast is over. */
static void SpellsCast_Hook()
{
	g_bSpellsHooked = true;
	SpellsCast_EachTarget(true);
}

static void SpellsCast_Unhook()
{
	if (g_bSpellsHooked)
	{
		g_bSpellsHooked = false;
		SpellsCast_EachTarget(false);
	}
}

static void SpellsCast_EachTarget(bool hook)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client) && IsFakeClient(client))
		{
			SpellsCast_SetHook(client, hook);
		}
	}
	int tank = -1;
	while ((tank = FindEntityByClassname(tank, "tank_boss")) != -1)
	{
		SpellsCast_SetHook(tank, hook);
	}
}

static void SpellsCast_SetHook(int entity, bool hook)
{
	SDKUnhook(entity, SDKHook_OnTakeDamage, Spells_OnTakeDamage);
	if (hook)
	{
		SDKHook(entity, SDKHook_OnTakeDamage, Spells_OnTakeDamage);
	}
}

/** Once a second: the damage hook goes when no cast counts any more. */
void SpellsCast_Tick(float now)
{
	if (!g_bSpellsHooked)
	{
		return;
	}
	for (int client = 1; client <= MaxClients; client++)
	{
		if (now < g_fSpellsHitEnds[client])
		{
			return;
		}
	}
	SpellsCast_Unhook();
}

public Action Spells_OnTakeDamage(int victim, int &attacker, int &inflictor, float &damage, int &damagetype)
{
	if (attacker < 1 || attacker > MaxClients || inflictor <= MaxClients || GetGameTime() >= g_fSpellsHitEnds[attacker]
		|| !IsValidEntity(inflictor))
	{
		return Plugin_Continue;
	}
	bool robot = victim <= MaxClients;
	if (robot && !Mods_IsRobot(victim))
	{
		return Plugin_Continue;
	}
	char classname[64];
	GetEntityClassname(inflictor, classname, sizeof(classname));
	if (!Spells_IsSpellEntity(classname))
	{
		return Plugin_Continue;
	}
	int maxHealth = robot ? Extras_MaxHealth(victim) : GetEntProp(victim, Prop_Data, "m_iMaxHealth");
	bool big = !robot || Extras_IsBoss(victim) || Titan_IsGiant(victim) || Extras_IsBuster(victim);
	damage = Spells_Damage(g_iSpellsCast[attacker], big, damage, maxHealth, g_cvSpellsDamage.FloatValue);
	return Plugin_Changed;
}

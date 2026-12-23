// Which weapon did the damage (native Law_GetEventWeapon, titantf/titan#776) and
// whether the hit was critical (native Law_GetEventCrit, titantf/titan#360).
// A weapon rule is about the weapon that hit, not the one in the player's hands
// when the hit lands: a rocket in the air, afterburn and a sentry gun all do
// damage while their owner holds something else. The damage hook knows it; a
// kill follows its last damage in the same tick, so player_death reuses it.

#define SENTRY_CLASSNAME "obj_sentrygun"

/** TF_CUSTOM id that kill and damage type rules use for a sentry gun. */
#define SENTRY_CUSTOM 30

enum struct DamageSource
{
	int attacker;      // 0 = nothing recorded
	int tick;
	int custom;        // TF_CUSTOM id, SENTRY_CUSTOM for every sentry hit
	bool crit;         // a critical hit
	bool known;        // false: use the held weapon
	int index;
	char classname[64];
}

/** The last damage each player took. */
static DamageSource s_Last[MAXPLAYERS + 1];
/** The event being fired; attacker 0 outside damage and kill events. */
static DamageSource s_Event;

void Weapon_ResetClient(int client)
{
	s_Last[client].attacker = 0;
}

static int Weapon_EntProp(int entity, const char[] prop)
{
	return entity > MaxClients && IsValidEntity(entity) && HasEntProp(entity, Prop_Send, prop)
		? GetEntPropEnt(entity, Prop_Send, prop) : -1;
}

/** Is `inflictor` a sentry gun of `builder`, or a rocket of one? */
bool Weapon_IsSentryOf(int inflictor, int builder)
{
	if (inflictor <= MaxClients || !IsValidEntity(inflictor))
	{
		return false;
	}
	char classname[64];
	GetEntityClassname(inflictor, classname, sizeof(classname));
	if (StrEqual(classname, "tf_projectile_sentryrocket"))
	{
		inflictor = Weapon_EntProp(inflictor, "m_hOwnerEntity");
	}
	return Weapon_EntProp(inflictor, "m_hBuilder") == builder;
}

/** Index and classname of a weapon entity. False when it is none. */
static bool Weapon_Read(int weapon, DamageSource source)
{
	if (weapon <= MaxClients || !IsValidEntity(weapon))
	{
		return false;
	}
	source.known = true;
	source.index = HasEntProp(weapon, Prop_Send, "m_iItemDefinitionIndex") ? GetEntProp(weapon, Prop_Send, "m_iItemDefinitionIndex") : -1;
	GetEntityClassname(weapon, source.classname, sizeof(source.classname));
	return true;
}

/** Remember what hit `victim`. Returns the damage type rules compare with. */
int Weapon_OnDamage(int victim, int attacker, int inflictor, int weapon, int custom, bool crit)
{
	DamageSource source;
	source.attacker = attacker;
	source.tick = GetGameTickCount();
	source.custom = custom;
	source.crit = crit;
	source.index = -1;
	if (Weapon_IsSentryOf(inflictor, attacker))
	{
		source.known = true;
		source.custom = SENTRY_CUSTOM;
		strcopy(source.classname, sizeof(source.classname), SENTRY_CLASSNAME);
	}
	else if (!Weapon_Read(weapon, source)
		&& !Weapon_Read(Weapon_EntProp(inflictor, "m_hOriginalLauncher"), source)
		&& !Weapon_Read(Weapon_EntProp(inflictor, "m_hLauncher"), source))
	{
		// Something else in the world (a pumpkin bomb) is not a weapon of the
		// player either; a hit by the player's own body leaves it unknown.
		Weapon_Read(inflictor, source);
	}
	s_Last[victim] = source;
	return source.custom;
}

/** A damage or kill event on `victim` starts: Law_GetEventWeapon answers for `attacker` until Weapon_EndEvent. */
void Weapon_BeginEvent(int victim, int attacker)
{
	if (s_Last[victim].attacker == attacker && s_Last[victim].tick == GetGameTickCount())
	{
		s_Event = s_Last[victim];
	}
}

void Weapon_EndEvent()
{
	s_Event.attacker = 0;
}

/** native bool Law_GetEventCrit(int client); */
public any Native_GetEventCrit(Handle plugin, int numParams)
{
	int client = GetNativeCell(1);
	return client > 0 && s_Event.attacker == client && s_Event.crit;
}

/** native bool Law_GetEventWeapon(int client, int &index, char[] classname, int maxlen); */
public any Native_GetEventWeapon(Handle plugin, int numParams)
{
	int client = GetNativeCell(1);
	if (client <= 0 || s_Event.attacker != client || !s_Event.known)
	{
		return false;
	}
	SetNativeCellRef(2, s_Event.index);
	SetNativeString(3, s_Event.classname, GetNativeCell(4));
	return true;
}

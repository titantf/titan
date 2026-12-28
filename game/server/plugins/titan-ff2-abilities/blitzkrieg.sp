// Part of titan-ff2-abilities.sp: the Blitzkrieg's damage settings (titantf/titan#4538) and rocket patterns
// (titantf/titan#4539). FF2 1.3.319 leaves both to add-ons that our servers do not have.

float g_flCritMulti[MAXPLAYERS + 1];   // the boss's "critmulti", 1 for no change
float g_flDamageMulti[MAXPLAYERS + 1]; // of the last rage_danmaku_condition
float g_flDamageUntil[MAXPLAYERS + 1]; // game time

/** The names of Custom Attributes, the add-on that FF2 asks for: FF2 finds them here when this plugin loads. */
public APLRes AskPluginLoad2(Handle self, bool late, char[] error, int length)
{
	CreateNative("TF2CustAttr_SetFloat", Native_Set);
	CreateNative("TF2CustAttr_SetString", Native_Set);
	CreateNative("TF2CustAttr_GetFloat", Native_GetFloat);
	CreateNative("TF2CustAttr_GetString", Native_GetString);
	RegPluginLibrary("tf2custattr");
	return APLRes_Success;
}

/**
 * The Blitzkrieg's damage, as TF2_OnTakeDamage of ff2r_danmaku_abilities.sp counts it. FF2 hooks that only through the
 * add-on tf_ontakedamage, which we do not have; with the add-on it does the work itself.
 */
Action OnTakeDamage(int victim, int &attacker, int &inflictor, float &damage, int &damagetype)
{
	if (attacker < 1 || attacker > MaxClients)
	{
		return Plugin_Continue;
	}
	float multi = (damagetype & DMG_CRIT) ? g_flCritMulti[attacker] : 1.0;
	if (g_flDamageUntil[attacker] > GetGameTime())
	{
		multi *= g_flDamageMulti[attacker];
	}
	if (multi == 1.0 || LibraryExists("tf_ontakedamage"))
	{
		return Plugin_Continue;
	}
	damage *= multi;
	return Plugin_Changed;
}

void ResetDamage(int client)
{
	g_flCritMulti[client] = 1.0;
	g_flDamageMulti[client] = 1.0;
	g_flDamageUntil[client] = 0.0;
}

/** A section of a boss config, or null. */
StringMap Section(StringMap cfg, const char[] key)
{
	ConfigValue value;
	if (cfg == null || !cfg.GetArray(key, value, sizeof(value)))
	{
		return null;
	}
	return view_as<StringMap>(value.section);
}

/** A name under "attributes" -> "custom" of a weapon in a boss config. */
bool CustomValue(StringMap item, const char[] name, float &value)
{
	StringMap custom = Section(Section(item, "attributes"), "custom");
	ConfigValue found;
	if (custom == null || !custom.GetArray(name, found, sizeof(found)))
	{
		return false;
	}
	value = StringToFloat(found.text);
	return true;
}

/**
 * The value of a "danmaku ..." name for the launcher in a boss's hands. It comes from the config, because FF2 hands the names
 * of these launchers to nobody: with numbers that are sums it writes "custom" ones as TF2's own attributes, which TF2
 * does not know. The level's settings win over the launcher's, as in FF2.
 */
bool RocketPattern(int weapon, const char[] name, float &value)
{
	if (StrContains(name, "danmaku ", false) != 0 || !IsValidEntity(weapon) || !HasEntProp(weapon, Prop_Send, "m_iItemDefinitionIndex"))
	{
		return false;
	}
	int owner = GetEntPropEnt(weapon, Prop_Send, "m_hOwnerEntity");
	if (owner < 1 || owner > MaxClients)
	{
		return false;
	}
	StringMap soul = Section(view_as<StringMap>(FF2R_GetBossData(owner)), "special_danmaku_soul");
	if (soul == null)
	{
		return false;
	}
	char key[64];
	IntToString(RoundToNearest(Setting(soul, "__currentdiff", 0.0)), key, sizeof(key));
	StringMap level = Section(Section(soul, "difficulty"), key);
	GetEntityClassname(weapon, key, sizeof(key));
	if (CustomValue(Section(level, key), name, value))
	{
		return true;
	}
	int index = GetEntProp(weapon, Prop_Send, "m_iItemDefinitionIndex");
	StringMap launchers = Section(Section(soul, "weapons"), "0");
	StringMap launcher;
	for (int i = 1; (launcher = NumberedSection(launchers, i)) != null; i++)
	{
		if (RoundToNearest(Setting(launcher, "index", -1.0)) == index)
		{
			return CustomValue(launcher, name, value);
		}
	}
	return false;
}

StringMap NumberedSection(StringMap cfg, int number)
{
	char key[12];
	IntToString(number, key, sizeof(key));
	return Section(cfg, key);
}

/**
 * FF2 also gives the players' weapons names here, such as "damage vs bosses", which it would count on top of x10. They
 * are not kept.
 */
any Native_Set(Handle plugin, int params)
{
	return 0;
}

any Native_GetFloat(Handle plugin, int params)
{
	char name[64];
	GetNativeString(2, name, sizeof(name));
	float value = GetNativeCell(3);
	RocketPattern(GetNativeCell(1), name, value);
	return value;
}

any Native_GetString(Handle plugin, int params)
{
	char value[256];
	GetNativeString(5, value, sizeof(value));
	int written;
	SetNativeString(3, value, GetNativeCell(4), true, written);
	return written;
}

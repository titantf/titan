// The functions of SMLib's entities.inc that JSE Tracker calls (titantf/titan#3540).
#if defined _smlib_entities_included
 #endinput
#endif
#define _smlib_entities_included

/** The first entity of this class (a * at the end is allowed) with this name in the map, or INVALID_ENT_REFERENCE. */
stock int Entity_FindByName(const char[] name, const char[] classname)
{
	char found[128];
	int entity = INVALID_ENT_REFERENCE;
	while ((entity = FindEntityByClassname(entity, classname)) != INVALID_ENT_REFERENCE)
	{
		GetEntPropString(entity, Prop_Data, "m_iName", found, sizeof(found));
		if (StrEqual(found, name, false))
		{
			return entity;
		}
	}
	return INVALID_ENT_REFERENCE;
}

stock void Entity_GetAbsOrigin(int entity, float origin[3])
{
	GetEntPropVector(entity, Prop_Data, "m_vecAbsOrigin", origin);
}

// titan-tf2loadout: a weapon of the loadout on the ground.

/** A weapon of ours on the ground (a death) goes away: nobody picks up what no backpack has. */
void Weapons_OnEntityCreated(int entity, const char[] classname)
{
	if (StrEqual(classname, "tf_dropped_weapon"))
	{
		SDKHook(entity, SDKHook_SpawnPost, Weapons_OnDropSpawned);
	}
}

public void Weapons_OnDropSpawned(int entity)
{
	RequestFrame(Weapons_CheckDrop, EntIndexToEntRef(entity));
}

public void Weapons_CheckDrop(any ref)
{
	int entity = EntRefToEntIndex(ref);
	if (entity > MaxClients && Tf2L_IsOurDrop(GetEntProp(entity, Prop_Send, "m_iEntityQuality"),
		GetEntProp(entity, Prop_Send, "m_iEntityLevel"), GetEntProp(entity, Prop_Send, "m_iAccountID"),
		GetEntProp(entity, Prop_Send, "m_iItemIDLow"), GetEntProp(entity, Prop_Send, "m_iItemIDHigh")))
	{
		RemoveEntity(entity);
	}
}

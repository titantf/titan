// titan-effects: the entities of an emote or AFK sprite over a head: an
// invisible anchor parented to the player with an env_sprite on it. Emote_Create
// (emote.sp) asks first whether the player may have it; disguise.sp makes the
// emote a disguised Spy copies, which is never an AFK sprite (#1841).
// emote_layout.sp puts it at its height and size.

/** The anchor on `client`, with its sprite in `spriteEnt`, or -1. The caller hooks who sees the sprite. */
int Emote_Build(int client, const char[] sprite, int &spriteEnt)
{
	if (!Titan_CanSpawnEntity())
	{
		return -1;
	}
	spriteEnt = CreateEntityByName("env_sprite");
	if (!Titan_IsValidEnt(spriteEnt))
	{
		return -1;
	}
	// Not a physics prop: its model has no physics, and TF2 logs an error for each one.
	int anchor = CreateEntityByName("prop_dynamic_override");
	if (!Titan_IsValidEnt(anchor))
	{
		RemoveEntity(spriteEnt);
		return -1;
	}
	float origin[3];
	GetClientAbsOrigin(client, origin);
	if (!IsModelPrecached(sprite))
	{
		PrecacheModel(sprite);
	}

	char targetName[32];
	Format(targetName, sizeof(targetName), "titan_anc%d", anchor);
	DispatchKeyValue(anchor, "targetname", targetName);
	DispatchKeyValue(anchor, "model", EMOTE_DUMMY_MODEL);
	DispatchKeyValue(anchor, "solid", "0");
	SetEntityRenderMode(anchor, RENDER_TRANSCOLOR);
	SetEntityRenderColor(anchor, 0, 0, 0, 0);
	DispatchSpawn(anchor);

	Format(targetName, sizeof(targetName), "titan_spr%d", spriteEnt);
	DispatchKeyValue(spriteEnt, "targetname", targetName);
	DispatchKeyValue(spriteEnt, "model", sprite);
	DispatchKeyValue(spriteEnt, "framerate", "30");
	DispatchKeyValue(spriteEnt, "spawnflags", "1");
	DispatchKeyValue(spriteEnt, "rendermode", "1");
	DispatchKeyValue(spriteEnt, "rendercolor", "255 255 255");
	DispatchSpawn(spriteEnt);
	Visible_SetMaterial(spriteEnt, sprite);

	TeleportEntity(anchor, origin, NULL_VECTOR, NULL_VECTOR);
	TeleportEntity(spriteEnt, origin, NULL_VECTOR, NULL_VECTOR);
	Titan_SetParent(anchor, spriteEnt);
	AcceptEntityInput(anchor, "DisableShadow");

	Titan_SetParent(client, anchor);
	return anchor;
}

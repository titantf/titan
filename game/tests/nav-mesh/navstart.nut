// The game starts a mesh at the first spawn point: put that one where its spawn room's teleport goes.
local spawn = Entities.FindByClassname(null, "info_player_teamspawn")
local best = 128.0, dest = null, door = null
while (spawn && (door = Entities.FindByClassname(door, "trigger_teleport")))
{
	local far = (door.GetOrigin() - spawn.GetOrigin()).Length()
	local to = Entities.FindByName(null, NetProps.GetPropString(door, "m_target"))
	if (far < best && to) { best = far; dest = to.GetOrigin() }
}
// The same when that spawn point only pushes its player off: the mesh starts at the first one that does not.
if (spawn && !dest && Pushed(spawn))
{
	local other = spawn
	while (!dest && (other = Entities.FindByClassname(other, "info_player_teamspawn")))
		if (!Pushed(other)) dest = other.GetOrigin()
}
// The second try (StartTeam, nav-mesh.sh): from this team's first spawn point, whose way down the first one cannot climb.
if ("StartTeam" in getroottable())
{
	local other = null
	dest = null
	while (!dest && (other = Entities.FindByClassname(other, "info_player_teamspawn")))
		if (other.GetTeam() == StartTeam && !Pushed(other)) dest = other.GetOrigin()
}
foreach (name in ["info_player_teamspawn", "info_player_start"])
{
	local first = Entities.FindByClassname(null, name)
	if (first && dest) first.SetAbsOrigin(dest)
	if (first) printl("Mesh start: " + name + " at " + first.GetOrigin())
}

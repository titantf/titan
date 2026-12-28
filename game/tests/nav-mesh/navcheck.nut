// Every area that can be walked to from this one, by id.
::Flood <- function(start)
{
	local seen = {}, queue = [start]
	seen[start.GetID()] <- start
	while (queue.len())
	{
		local from = queue.pop()
		for (local dir = 0; dir < 4; dir++)
		{
			local next = {}
			from.GetAdjacentAreas(dir, next)
			foreach (to in next)
			{
				if (to.GetID() in seen) continue
				seen[to.GetID()] <- to
				queue.append(to)
			}
		}
	}
	return seen
}
// Where the launcher next to a spawn point throws its player: vsh_crevice_b5 has the boss start in a pit under the arena,
// and vshbots_move puts a bot boss on a launcher (titantf/titan#3707). Over such a launcher a second push carries him aside.
::Launched <- function(spawn)
{
	local pad = null, near = 99999.0, result = null
	while (pad = Entities.FindByClassname(pad, "trigger_multiple"))
	{
		if (pad.GetName().find("launcher_trigger") != 0) continue
		local at = pad.GetOrigin(), far = (at - spawn.GetOrigin()).Length(), push = null
		if (far > near) continue
		while (push = Entities.FindByClassname(push, "trigger_push"))
		{
			local over = push.GetOrigin()
			if (over.z - at.z < 800 || fabs(over.x - at.x) > 64 || fabs(over.y - at.y) > 64) continue
			near = far
			result = NavMesh.GetNearestNavArea(over, 400.0, false, false)
		}
	}
	return result
}
// The areas that spawn points stand on, by id. Team 0: of all teams. A spawn point off the mesh gives the id -1.
// One that pushes its player off does not count.
::SpawnAreas <- function(team)
{
	local areas = {}, spawn = null
	while (spawn = Entities.FindByClassname(spawn, "info_player_teamspawn"))
	{
		if (team && spawn.GetTeam() != team) continue
		if (Pushed(spawn)) continue
		local area = NavMesh.GetNearestNavArea(spawn.GetOrigin(), 256.0, false, false)
		if (!area) area = Launched(spawn)
		if (area) areas[area.GetID()] <- area
		else areas[-1] <- null
	}
	return areas
}
// How many areas of the mesh each team can walk to from its best spawn point. In some payload race maps every spawn point
// belongs to one team until a round starts: then the other team gets the worst of all spawn points.
::MeshCheck <- function(team)
{
	local all = {}
	NavMesh.GetAllAreas(all)
	local spawns = SpawnAreas(team), own = spawns.len() > 0, result = -1
	if (!own) spawns = SpawnAreas(0)
	foreach (area in spawns)
	{
		local count = area ? Flood(area).len() : 0
		if (result < 0 || (own ? count > result : count < result)) result = count
	}
	if (result < 0) result = 0
	printl("Mesh check: team " + team + " reaches " + result + " of " + all.len() + " areas" + (own ? "" : ", the worst of all spawn points"))
}
// Only doors between two points: they open for the team that spawns there.
::Blocker <- "nothing"
::OnlyDoors <- function(from, to)
{
	local ignore = null
	for (local i = 0; i < 6; i++)
	{
		local trace = { start = from, end = to, mask = 81931, ignore = ignore } // MASK_PLAYERSOLID_BRUSHONLY
		TraceLineEx(trace)
		if (!trace.hit) return true
		if (!("enthit" in trace) || !trace.enthit) return false
		local what = trace.enthit.GetClassname()
		if (what == "prop_dynamic" && trace.enthit.GetModelName().find("door") != null) what = "func_door" // the door you see
		::Blocker <- what + " at " + trace.pos
		if (what != "func_door" && what != "func_door_rotating" && what != "func_respawnroomvisualizer") return false
		ignore = trace.enthit
		ignore.AddSolidFlags(4) // not solid: a door and the brush that moves it can fill the same place
		from = trace.pos
	}
	return false
}
::Box <- function(area)
{
	local a = area.GetCorner(0), b = area.GetCorner(2)
	return { area = area, x0 = a.x, y0 = a.y, x1 = b.x, y1 = b.y, z = area.GetCenter().z }
}
// First over an edge of at most 200 units. Where that is not enough, over a drop that a bot still takes (its limit is
// 1000): the boss of vsh_titantf_battleground_beta_2_fixed starts on a ledge 544 units above the arena.
::JoinRooms <- function()
{
	JoinDown(200)
	JoinDown(900)
}
::JoinDown <- function(drop)
{
	local all = {}, done = {}
	NavMesh.GetAllAreas(all)
	foreach (id, area in SpawnAreas(0))
	{
		if (!area || id in done) continue
		local room = Flood(area)
		if (room.len() * 2 >= all.len()) continue
		local inside = [], x0 = 99999.0, y0 = 99999.0, x1 = -99999.0, y1 = -99999.0
		foreach (roomId, part in room)
		{
			done[roomId] <- true
			local a = Box(part)
			inside.append(a)
			if (a.x0 < x0) x0 = a.x0
			if (a.y0 < y0) y0 = a.y0
			if (a.x1 > x1) x1 = a.x1
			if (a.y1 > y1) y1 = a.y1
		}
		local reach = 80.0, near = 0, doors = 0
		foreach (other in all)
		{
			if (other.GetID() in room) continue
			local b = Box(other)
			if (b.x0 > x1 + reach || b.x1 < x0 - reach || b.y0 > y1 + reach || b.y1 < y0 - reach) continue
			foreach (a in inside)
			{
				local z = b.z - a.z
				if (z > 40 || z < -drop) continue // a way out can be a drop
				// The gap on each axis. Below zero they overlap there, by that much.
				local gx = b.x0 - a.x1 > a.x0 - b.x1 ? b.x0 - a.x1 : a.x0 - b.x1
				local gy = b.y0 - a.y1 > a.y0 - b.y1 ? b.y0 - a.y1 : a.y0 - b.y1
				// "gx > gy" alone is never stored when the next thing tests it: a slip in the script language's compiler.
				local alongX = gx > gy ? true : false, gap = alongX ? gx : gy, overlap = alongX ? -gy : -gx
				if (gap < -1 || gap > reach || overlap < 20) continue
				near++
				local p, q
				if (alongX)
				{
					local y = ((a.y0 > b.y0 ? a.y0 : b.y0) + (a.y1 < b.y1 ? a.y1 : b.y1)) / 2
					local east = b.x0 >= a.x1 - 1
					p = Vector(east ? a.x1 - 8 : a.x0 + 8, y, a.z + 40)
					q = Vector(east ? b.x0 + 8 : b.x1 - 8, y, b.z + 40)
				}
				else
				{
					local x = ((a.x0 > b.x0 ? a.x0 : b.x0) + (a.x1 < b.x1 ? a.x1 : b.x1)) / 2
					local south = b.y0 >= a.y1 - 1
					p = Vector(x, south ? a.y1 - 8 : a.y0 + 8, a.z + 40)
					q = Vector(x, south ? b.y0 + 8 : b.y1 - 8, b.z + 40)
				}
				// Out through the door first, then down to the floor behind it.
				local over = Vector(q.x, q.y, p.z > q.z ? p.z : q.z)
				p.z = over.z
				if (!OnlyDoors(p, over) || !OnlyDoors(over, q)) continue
				local side = alongX ? (b.x0 >= a.x1 - 1 ? 1 : 3) : (b.y0 >= a.y1 - 1 ? 2 : 0) // north 0, east 1, south 2, west 3
				a.area.ConnectTo(b.area, side)
				if (z >= -40) b.area.ConnectTo(a.area, (side + 2) % 4) // nobody walks back up a drop
				doors++
				printl("Join: " + p + " to " + q + ", gap " + gap)
			}
		}
		if (doors) printl("Rooms joined: " + room.len() + " areas at " + area.GetCenter() + ", in " + doors + " places")
		else printl("Room apart: " + room.len() + " areas at " + area.GetCenter() + ", no way out found, " + near + " areas are near, blocked by " + Blocker)
	}
}

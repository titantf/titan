# Health check

`health-check.sh` runs every 5 minutes on every server (`titan-tf2-health.timer`, titantf/titan#1803). It starts a
server that is down, and restarts one that hangs. A hang needs all of these: no map load in the last 4 minutes that did
not end, 7 unanswered public queries over 2 minutes, a console that wrote nothing in the last minute (typed commands left
out), and no answer to an `echo` typed into the console. A hang is over within about 10 minutes, and the console tail is
kept in `/srv/titan/crashes`.

It also tells staff in the tickets channel when the disk is 92% full, once a day until it is below 90% again
(titantf/titan#2422). Below 10% free the server downloads no new maps of its rotation.

One server also looks at the website, which cannot say itself that it is down (titantf/titan#2428). After 3 checks in a
row without an answer (10 minutes) staff read it in the tickets channel, by the staff webhook (`/srv/titan/secrets/staff-webhook`, root, mode 600, one line), and once more when it
works again. Choose that server with `sudo touch /srv/titan/site-watch`. Only one, or staff get every message twice.

- What it decided: `journalctl -t titan-health`.
- Keep a stopped server down: `sudo touch /srv/titan/health-hold`, and remove the file afterwards.
- Install or update it alone, without a restart: `sudo sh game/server/health-check-install.sh`.

Do not go back to the query alone: a server that bans its own address (failed rcon logins) stops answering it for an
hour. On 23 Dec 2026 that restarted two servers with players on.

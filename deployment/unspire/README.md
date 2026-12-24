# Unspire operator guide

Unspire is a private multiplayer server and Windows launcher for StarCraft: Remastered, built on [ShieldBattery](https://github.com/ShieldBattery/ShieldBattery). The server runs on Linux. Each player runs the same Windows build alongside a separately installed StarCraft: Remastered. Each PC simulates the match. The server handles accounts, maps, lobbies, recordings and a [rally-point2](https://github.com/ShieldBattery/rally-point2) relay for game commands. Only the server needs incoming ports for this mode.

## Play on LAN

Use the same Windows release on each PC and connect to the same trusted local network. Each player needs their own supported StarCraft installation. LAN play runs without a private server, invitation or account.

1. Choose **Play on LAN** in the launcher or its tray menu. If Windows asks, allow Unspire and its LAN helper on **Private** networks.
2. One player picks **Host a game** and selects a standard melee map (SCM or SCX, up to 16 MB). Choose a map you can share. Anyone on the local subnet can see the lobby and join an open slot.
3. The other players select **Join** beside the host, choose a race and click **Ready**. The host supplies the map automatically. After all guests are ready, the host selects **Start game**.

Games support two to eight players, up to the map’s capacity. Classic and Casual are available. Server recordings, recovery and rejoining after a crash are unavailable. Keep the host launcher open until everyone finishes.

Discovery uses IPv4 multicast and broadcast on UDP 43762. Lobby and map traffic use TLS, and the host runs a local QUIC relay for the match. No router port forwarding is needed. Use a network that lets devices communicate directly. Guest Wi-Fi isolation or a firewall block can prevent discovery or joining. LAN players choose their own names, so join only a host you trust.

## Play

1. Download the same **Unspire-Windows** artifact from a successful **Unspire Windows** workflow run on the `rallyroom` branch. Extract the archive. The installer replaces an existing RallyRoom installation and keeps its settings, saved servers and certificate files. The automated build is unsigned. Windows application control may prevent installation or game launch. Keep Windows security enabled.
2. Open the app, enter the operator's IPv4 address and connect over HTTPS. Use **Copy server address** to share the address privately. The launcher saves up to eight successful addresses on this PC. Accounts are kept separate by server.
3. Create an account with a one-use invitation. The operator should create the first account, which has permission to grant administrative rights. A lobby join code and a registration invitation serve different purposes.
4. Host a custom lobby. Choose a map that everyone has permission to use. The map picker and enlarged preview show playable slots for the selected game type and dimensions in tiles. The countdown shows the map image. Add players or computers and choose the usual match options. Use **Gameplay enhancements** when hosting or editing the lobby. Use Map Settings games keep the original controls.
5. **Casual** enables the wider view, 48-unit selection, multiple buildings, extended control groups, shortcuts and recovery options. **Disable all** selects **Classic**. Check individual options or set a limit from 12 to 48 to customize the lobby. **Save preset** stores one custom preset locally. The host decides what is available to everyone.
6. During play, open the **F10** menu to switch permitted controls off or back on locally. Recovery and the disconnect timer stay fixed at match start.

On an ultrawide monitor, use **HD** graphics and leave **Pillarbox (4:3 aspect ratio)** off in Video settings. The game fills the window automatically. For windowed play, choose a 21:9 or 32:9 size. The minimap and command card stay in the corners. With **Split console** off, the game uses full-size original console art in three pieces on ultrawide screens.

| Control | Effect when enabled |
| --- | --- |
| Wider view | In HD, start at 1.5× width on a 16:9 screen. Ultrawide screens start farther out, up to 2×. At the width limit, or when the host disables wider view, you see less of the map vertically. Scroll down over the map to zoom out to 2× or up to return to 1×. The F10 readout shows the measured width. Small maps limit the maximum. |
| F10 → Split console | Your race's console split into three pieces along the bottom: the minimap on the left, the status panel, portrait and APM count in the middle, and the command card on the right. The map runs between and behind them. They show SC:R's own console art, scaled down; turn on **Race art** to frame them in Unspire's own art for your race instead. On by default at 70%. Adjust it from 50% to 100% or turn it off; the choices are kept for later games. HD graphics only. |
| Drag over units | Select up to the lobby limit. Mobile units take priority in mixed boxes. |
| Double-click a unit | Select your matching units on screen, up to the lobby limit of 12–48. |
| Double-click a building | With **Multiple buildings** enabled, select your matching buildings on screen up to the lobby limit. Double-click any Hatchery, Lair or Hive to select all three types together. |
| Drag over buildings | Select several buildings. The primary building supplies the command card. |
| Select Larva (S) | Select larvae from all selected Hatcheries, Lairs and Hives, up to the lobby limit. |
| Ctrl + number, Shift + number, number | Save, extend or recall a group. Press the number twice quickly to center the view on the group. |
| F2 | Select available army units up to the current limit |
| Idle worker button or F3 | Select and center the next idle worker. The button above the minimap shows how many are idle and disappears at zero. The green count to the right of supply includes all completed Drones, SCVs and Probes, even inside refineries or transports. |
| Tab | Cycle through types in the selection |
| Distribute training and upgrades | Each training order goes to a matching building with the shortest available queue. Each upgrade or research order goes to one free building of the same type. When the primary building is busy, another available one supplies the command card. |
| Auto-mine at resource rally points | Newly trained SCVs, Probes and Drones gather from the selected mineral patch or gas building. |

Use version 12.5.6 or later on every PC for auto-mining. In a Casual game the host can uncheck **Auto-mine at resource rally points**. In a Classic game the host can enable just that option. Players can switch it off in the F10 menu. Rally a Command Center, Nexus, Hatchery, Lair or Hive directly onto the resource. Workers rallied to a bare geyser wait for an Extractor, Refinery or Assimilator you own to finish there. Giving a worker a different order cancels its assignment. Ground rallies and workers already in the field keep their usual behavior.

Groups of 13–48 units fill the bottom panel with one portrait per unit. Multiple buildings appear above the primary building’s queue. Click a portrait to select just that unit, Shift-click to remove it, Ctrl-click to keep its type, or right-click to center the camera on it.

The client splits movement, targeted orders, stop, hold and larva morphs into ordinary commands and restores the primary selection. Other commands apply to the primary selection. The lobby controls leave unit statistics, resources and game speed alone.

## Private server interface

Since version 12.5.7, **Play** opens in the lobby browser. **Chat** opens your first joined channel or the channel list if you have none. **Whispers** opens private conversations. Use **Alt + H** for the chat sidebar and **Alt + E** for friends. From a lobby, right-click another player and select **Invite to Lobby**. Players can choose who may invite them in **Settings → Notifications**.

The private server advertises available features in `/config`. Restart the client after changing server settings. By default, the interface hides ranked queues, ladder and leagues, external account connections, email verification and image uploads. Email addresses remain part of signup. Disabling delivery leaves verification status unchanged. Members can change their password while signed in. Store credentials safely because the private gateway blocks guest account recovery.

The server enables email verification controls when all three Mailgun settings are present, and image uploads when Google Cloud credentials are provided. Set `UNSPIRE_RANKED=true` (the older `RALLYROOM_RANKED` name also works) on the web service only if you intend to administer competitive play, including map pools and queue schedules. These interface settings do not grant permissions or change access controls.

## Continue a recording

This experimental feature extends [WillemKauf's replay work](https://github.com/WillemKauf/ShieldBattery/tree/2a711c8d6b01014f1d9fcd25914da6fbc423381c). It requires an Unspire recording with recovery enabled, its original game record, and access to the map. A continuation starts a new game and replays the recorded commands to a chosen frame. Use a frame before anyone left.

* Against computers, open the replay inspector, choose **Take control**, select the time, and start in your original seat.
* For multiplayer, use **Take control** to get a command of the form `/resume <gameId> <frame>`. Recreate the lobby with the same host, players, seats, teams, races, computers, map, alliance settings and simulation options. Enable recovery. Use a game without observers. Everyone marks ready and the host enters the command in lobby chat. The server checks the seats, chooses its stored recording and distributes the same file hash, seed and frame to everyone.
* For a temporary network outage, leave the game process open. The existing transport retries the connection while the simulation waits. **Wait for disconnected players** extends the manual drop countdown from 45 seconds to five minutes. **A game process that exits cannot yet rejoin the same running match.** Starting a recording is a separate path that requires a saved replay.

The controls and multiplayer continuation require live validation on Windows. Test a small melee game, free-for-all and fixed teams with computers before depending on recovery. Use the same client build and game version on every PC.

## Host a server

Run shell commands from the repository root. Use a Linux host with Docker Engine and Compose, Node.js, Git, OpenSSL and curl. The initial container builds compile Rust locally and may take a while.

```sh
export RR_INSTANCE="$HOME/.local/state/rallyroom/instance"
deployment/unspire/build.sh
node deployment/unspire/bootstrap.mjs "$RR_INSTANCE" "$LAN_IPV4"
unspire_compose() {
  docker compose --env-file "$RR_INSTANCE/private.env" -f deployment/unspire/compose.yml "$@"
}
unspire_compose up -d
unspire_compose ps -a
deployment/unspire/check.sh "$RR_INSTANCE"
```

Set `LAN_IPV4` to a local IPv4 address assigned to the server. Bootstrap runs once. The Compose project, database, image tags and instance directory keep their `rallyroom` names, so a server set up under that name keeps its volumes and data. Back up the entire private directory and the database and uploaded-files volumes. Put the directory outside the checkout. The migration container should exit successfully. Seven services stay up. The local check returns exit code 2 when a private certificate is required. For a private match, use one of the certificate options below. A publicly trusted certificate allows IP-only setup.

### Direct Internet access

Use a reachable public IPv4 address. If the server is behind a router, forward **TCP 443** and **UDP 14900** to its fixed LAN address. These are the gateway and the game relay. Keep the database, coordinator and monitoring ports private. Carrier-grade NAT requires arranging a reachable public address with the ISP. Clients on the same LAN as the server need a router that permits connections to its public address from inside.

#### Option A — Unspire authority

Unspire 12.8.0 and later trust any server certificate the Unspire authority signed, so players only enter the server IP: no certificate file, no fingerprint check. The authority's public certificate ships in the app (`app/unspire-authority.ts`); its key stays with the operator who holds it. Issue the gateway's certificate from that key for each address players connect to, then reload the gateway:

```sh
node deployment/unspire/authority.mjs issue "$AUTHORITY_DIR" "$RR_INSTANCE/tls" "$PUBLIC_IPV4"
unspire_compose exec -T gateway nginx -s reload
```

`issue` writes `key.pem` and `cert.pem` (the server certificate followed by the authority's), valid for two years. Issue a new one before it expires or when the address changes. Builds before 12.8.0 don't know the authority, so switch a server to an authority certificate only once every player runs 12.8.0 or later; until then they keep using the file from Option B, which 12.8.0 still accepts. A fork that runs its own servers creates its own authority with `node deployment/unspire/authority.mjs create "$AUTHORITY_DIR"` and puts the certificate it prints in `app/unspire-authority.ts`. Keep the authority key out of Git and off machines you don't control: anyone holding it can sign a certificate every player trusts.

#### Option B — Per-player certificate file

Bootstrap creates a self-signed certificate for the LAN IP. For a different advertised IP, set `PUBLIC_IPV4` locally and run these commands between matches.

```sh
node deployment/unspire/private-certificate.mjs "$RR_INSTANCE" "$PUBLIC_IPV4"
unspire_compose up -d --force-recreate coordinator relay graphql web gateway
```

Give each player **only** the public file named after the address, e.g. `192.0.2.1.der`. The player should compare its SHA-256 fingerprint with the operator through an independent trusted channel. On Windows use `Get-FileHash -Algorithm SHA256`. Put the verified file in `%USERPROFILE%\.unspire\` with its original name (files already in `%USERPROFILE%\.rallyroom\` keep working). Keep it out of the Windows certificate store. Restart Unspire and enter the server IP. Replace the file if the address or certificate changes and before the 180-day expiration. The app checks the exact leaf certificate, address and validity period. Delete the per-IP file to return to the Unspire authority and ordinary public trust.

#### Option C — Public certificate

Obtain a trusted TLS certificate that includes that IPv4 address in its subject alternative names. Keep the full chain and key outside Git. Certificate issuance can publish the address in certificate transparency logs. Sharing the address also reveals it to recipients. Consider this before making a home service reachable.

Set `PUBLIC_IPV4`, `FULLCHAIN` and `PRIVATE_KEY` locally. With no active games, apply the address and certificate and restart the affected services.

```sh
node deployment/unspire/configure.mjs "$RR_INSTANCE" "$PUBLIC_IPV4" "$FULLCHAIN" "$PRIVATE_KEY"
unspire_compose up -d --force-recreate coordinator relay graphql web gateway
deployment/unspire/check.sh "$RR_INSTANCE"
```

Renew before expiry. Repeat the configuration command on renewal. When the IP is unchanged, reload only the gateway with `unspire_compose exec -T gateway nginx -s reload`. Validate access from a second network by connecting with the app and completing a two-player match. An HTTPS request alone cannot test UDP.

### Updates

Unspire 12.9.0 and later update themselves from the server they connect to. They check `https://<server>/updates/update.json` when they connect and every 30 minutes, and when a later release is there they offer it: **Update now** downloads the installer, checks it, installs it, and opens Unspire again connected to the same server. **Later** leaves a small download mark next to the version number in the title bar that brings the offer back. An update never starts during a game.

The app installs only releases signed by the release key whose public half it ships (`app/unspire-release-key.ts`), so a server can't push software to the players who connect to it. Keep the release key with the operator who builds releases, out of Git and apart from the server certificate authority. Publish a built installer into the directory the gateway serves at `/updates/`:

```sh
node deployment/unspire/release.mjs publish "$RELEASE_KEY_DIR" "$RR_INSTANCE/updates" dist/Unspire-setup-<version>.exe
```

Add `--required` for a release players must install before they keep playing: the offer then has no **Later**. `publish` keeps the previous installer and removes older ones. A fork that builds its own releases creates its own key with `node deployment/unspire/release.mjs create-key "$RELEASE_KEY_DIR"` and puts the public key it prints in `app/unspire-release-key.ts`.

### Invitations

```sh
deployment/unspire/invite.sh "$RR_INSTANCE"
```

Each command issues a single-use code valid for 24 hours. Give it to one person privately. The first account gets permission-management access. The supplied deployment has no outgoing email delivery and disables optional cloud-backed profile image processing. Configure mail separately before relying on password resets.

Keep this an invite-only service. Do not commit deployment details, certificates, logs, invite codes or player recordings. To stop the server while preserving data use `unspire_compose stop`.

### Account storage and private access

The PostgreSQL volume holds user records, email and signup IP addresses, password hashes and permissions. Redis holds live sessions. Keep database dumps and all files from the instance directory private. Restrict access to Docker and the host account. Deleting the database volume removes accounts.

The first account can edit permissions. To issue invitations in the app, open your profile, select **Admin** and **Permissions**, enable **Manage signup codes** and save. Use **Admin** → **Signup codes** and set a short lifetime and a single use for each friend. Keep the operator invitation separate from the public certificate.

Run the gateway and web server from the same version. The gateway checks GraphQL requests against the web session, applies request limits and leaves only the gateway and game relay reachable from outside Docker. Anonymous clients can still fetch the launcher configuration and translations, sign in, and submit invitations. File links are temporary credentials. Avoid sharing or logging them. The native game authenticates its reports with a per-game code. Keep the gateway in front of both application services and never publish their internal ports.

The private certificate authenticates the server. Anyone with the public certificate can try to connect. Membership depends on the invitation and account credentials. The unsigned client build provides no proof that a player is running an unmodified copy.

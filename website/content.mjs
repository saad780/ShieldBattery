// What the site says: the steps to start playing, the features Unspire adds on top of ShieldBattery,
// and the credits for everything Unspire didn't make itself. Keep claims to what Unspire actually
// ships, and leave ShieldBattery's own features out of the feature list.

export const TRADEMARKS =
  'StarCraft is a registered trademark of Blizzard Entertainment, Inc. Unspire is developed solely ' +
  'by members of the community, unaffiliated with Blizzard, and is not officially endorsed or ' +
  'supported by Blizzard. Unspire is a fork of ShieldBattery and is not affiliated with or endorsed ' +
  'by the ShieldBattery project.'

export const GETTING_STARTED = [
  {
    title: 'Install Unspire',
    text: 'Download the installer and run it. You need Windows 10 or 11 and StarCraft: Remastered.',
  },
  {
    title: 'Get invited',
    text:
      "Ask whoever hosts your group's server for its address and a one-time invitation code, " +
      'then create your account.',
  },
  {
    title: 'Play',
    text:
      'Open a lobby with your friends. When a new version is out, Unspire offers to update ' +
      'itself in one click.',
  },
]

export const FEATURES = [
  {
    title: 'In-game controls',
    items: [
      {
        name: 'Casual or Classic',
        text:
          'Each lobby picks Casual, Classic or a saved preset of the controls below, and any ' +
          'player can switch them off for themselves with F10.',
      },
      {
        name: 'Bigger selections',
        text:
          'Drag, double-click and control groups go past 12 units, up to a limit of 12 to 48 ' +
          'that the host sets.',
      },
      {
        name: 'Every portrait',
        text: 'With more than 12 units selected, the console shows every one, and each is clickable.',
      },
      {
        name: 'Wider view',
        text: 'In HD the map starts 1.5 times wider, and the mouse wheel zooms between 1× and 2×.',
      },
      {
        name: 'Multiple buildings',
        text:
          'Select several buildings at once. Double-click a Hatchery to select every Hatchery, ' +
          'Lair and Hive on screen.',
      },
      {
        name: 'Production that spreads itself',
        text:
          'Each unit you train goes to the matching building with the shortest queue, and each ' +
          'upgrade to a free one.',
      },
      {
        name: 'Select Larva',
        text: 'Press S to select the larvae of every selected Hatchery, Lair and Hive.',
      },
      {
        name: 'Jump to a group',
        text: "Press a control group's number twice to move the view to it.",
      },
      {
        name: 'Shortcuts',
        text: 'F2 selects your army, F3 your next idle worker, and Tab cycles through unit types.',
      },
      {
        name: 'Auto-mine',
        text: 'Workers rallied to a mineral patch or gas building start gathering on their own.',
      },
    ],
  },
  {
    title: 'HUD and look',
    items: [
      {
        name: 'Split console',
        text:
          "StarCraft's console, split into three smaller pieces along the bottom, with the " +
          'battlefield showing between them. Sized from 50% to 100%, in HD.',
      },
      {
        name: 'Race art',
        text: 'Optional frames for the split console, made for each race.',
      },
      {
        name: 'Worker count',
        text:
          'A count of all your workers next to your minerals, and an idle-worker button above ' +
          'the minimap.',
      },
      {
        name: 'A new look',
        text: 'A dark violet theme across the launcher and the in-game overlay.',
      },
    ],
  },
  {
    title: 'Your own server',
    items: [
      {
        name: 'Host it yourself',
        text:
          'Run an Unspire server at home or on a small machine with Docker Compose. Players ' +
          'connect by its address.',
      },
      {
        name: 'Invite-only',
        text:
          'New accounts need a one-time invitation, and recordings and their links are for ' +
          'members only.',
      },
      {
        name: 'Secure without setup',
        text:
          'Connections are encrypted, and on a server signed by the Unspire authority players ' +
          "don't install certificate files.",
      },
      {
        name: 'Made for playing with friends',
        text:
          'Ranked play is out of the way: Play opens the lobbies, and chat and whispers are in ' +
          'the main menu.',
      },
      {
        name: 'Continue a recording',
        text: 'Experimental: take control of a recorded game at any point and play on from there.',
      },
      {
        name: 'Patient with drops',
        text: 'Wait up to five minutes for a disconnected player instead of 45 seconds.',
      },
      {
        name: 'Add friends by name',
        text: 'Send a friend request by typing a name.',
      },
    ],
  },
  {
    title: 'Launcher',
    items: [
      {
        name: 'Updates itself',
        text:
          'New versions come from your server: Update now installs and reopens Unspire, ' +
          "reconnected. Never during a game, and only releases signed by Unspire's release key.",
      },
      {
        name: 'Your servers, remembered',
        text: 'Unspire remembers the servers you use and keeps a separate account on each.',
      },
    ],
  },
]

export const CREDITS = [
  {
    title: 'Built on ShieldBattery',
    intro:
      'Unspire is a fork of ShieldBattery. Nearly everything in it, from the launcher and the ' +
      "game DLL to the server, is the ShieldBattery project's work.",
    items: [
      {
        name: 'ShieldBattery',
        url: 'https://github.com/ShieldBattery/ShieldBattery',
        text:
          'The community platform for StarCraft that Unspire is built from, by Travis Collins ' +
          '(tec27) and the ShieldBattery contributors.',
        license: 'MIT License, Copyright (c) 2016 Travis Collins',
      },
      {
        name: 'sb_init',
        url: 'https://github.com/ShieldBattery/ShieldBattery/blob/master/tools/SB_INIT_BINARY_LICENSE.txt',
        text:
          "ShieldBattery's prebuilt game loader, shipped unmodified with its notice, free, for " +
          "use with Unspire's game DLL only.",
        license: 'ShieldBattery sb_init Binary License',
      },
      {
        name: 'rally-point2',
        url: 'https://github.com/ShieldBattery/rally-point2',
        text: "ShieldBattery's game networking: the in-game connection and the server's relay.",
        license: 'MIT or Apache-2.0',
      },
      {
        name: 'Replay continuation prototype',
        url: 'https://github.com/WillemKauf/ShieldBattery/tree/2a711c8d6b01014f1d9fcd25914da6fbc423381c',
        text: "WillemKauf's replay work, which Continue a recording builds on.",
        license: 'MIT License',
      },
    ],
  },
  {
    title: 'StarCraft',
    items: [
      {
        name: 'StarCraft: Remastered',
        url: 'https://starcraft.com',
        text:
          'By Blizzard Entertainment. Unspire needs it installed and includes none of it. ' +
          'Minimap previews are drawn from its map data on your PC.',
        license: 'StarCraft is a registered trademark of Blizzard Entertainment, Inc.',
      },
    ],
  },
  {
    title: 'Game internals',
    items: [
      {
        name: 'whack, aise and scarf',
        url: 'https://github.com/neivv',
        text:
          'By neivv: function hooking, StarCraft data structures and the binary analysis the ' +
          'game DLL relies on.',
        license: 'MIT and Apache-2.0',
      },
      {
        name: 'samase_scarf',
        url: 'https://github.com/tec27/samase_scarf',
        text: "Finds StarCraft: Remastered's internals at runtime. A fork of neivv's crate.",
        license: 'Apache-2.0',
      },
      {
        name: 'egui',
        url: 'https://github.com/emilk/egui',
        text: 'The in-game overlay: the F10 panel, the worker count and the split console controls.',
        license: 'MIT or Apache-2.0',
      },
      {
        name: 'Tokio, hyper and rustls',
        url: 'https://tokio.rs',
        text: "The game DLL's networking and encrypted connections.",
        license: 'MIT; rustls Apache-2.0, ISC or MIT',
      },
      {
        name: 'Rust',
        url: 'https://www.rust-lang.org',
        text: 'The language the game DLL is written in.',
        license: 'MIT or Apache-2.0',
      },
    ],
  },
  {
    title: 'Launcher and server',
    items: [
      {
        name: 'Electron and Node.js',
        url: 'https://www.electronjs.org',
        text: 'The launcher runs on Electron (with Chromium) and the server on Node.js.',
        license: 'MIT',
      },
      {
        name: 'React',
        url: 'https://react.dev',
        text: "The launcher's interface, with styled-components, Redux, motion and i18next.",
        license: 'MIT',
      },
      {
        name: 'Koa and node-postgres',
        url: 'https://koajs.com',
        text: "The server's web API and its database access.",
        license: 'MIT',
      },
      {
        name: 'PostgreSQL, Redis and nginx',
        url: 'https://www.postgresql.org',
        text: "The server's database, sessions and HTTPS gateway, run from their Docker images.",
        license: 'PostgreSQL License; Redis RSALv2 or SSPLv1; nginx BSD-2-Clause',
      },
    ],
  },
  {
    title: 'Fonts, icons and sounds',
    items: [
      {
        name: 'Inter',
        url: 'https://rsms.me/inter/',
        text: 'By Rasmus Andersson. Text in the launcher and in game.',
        license: 'SIL Open Font License 1.1',
      },
      {
        name: 'Sofia Sans',
        url: 'https://github.com/lettersoup/Sofia-Sans',
        text: 'By Lettersoup. Headings and numbers, regular and condensed.',
        license: 'SIL Open Font License 1.1',
      },
      {
        name: 'Noto Sans KR and SC, Noto Color Emoji, Do Hyeon',
        url: 'https://fonts.google.com/noto',
        text: 'Korean and Chinese text in game, and emoji in chat.',
        license: 'SIL Open Font License 1.1',
      },
      {
        name: 'Material Symbols',
        url: 'https://github.com/google/material-design-icons',
        text: 'By Google. Icons in the launcher and in game.',
        license: 'Apache-2.0',
      },
      {
        name: 'Codicons',
        url: 'https://github.com/microsoft/vscode-codicons',
        text: "By Microsoft. The launcher's window buttons.",
        license: 'Creative Commons Attribution 4.0',
      },
      {
        name: 'Interface Sounds by Kenney',
        url: 'https://kenney.nl/assets/interface-sounds',
        text: 'Clicks, alerts, the play button and the lobby countdown.',
        license: 'CC0',
      },
      {
        name: '"Ticking Clock, A" by InspectorJ',
        url: 'https://freesound.org/s/343130/',
        text: 'The countdown ticks.',
        license: 'Creative Commons Attribution 4.0',
      },
      {
        name: 'Match found sound by funnyman850',
        url: 'https://freesound.org/people/funnyman850/sounds/194812/',
        text: 'The match found sound.',
        license: 'CC0',
      },
    ],
  },
]

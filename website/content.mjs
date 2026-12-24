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
    title: 'Install the Windows launcher',
    text: 'Install StarCraft: Remastered first, then download and run Unspire on the same PC.',
  },
  {
    title: 'Playing on the same network?',
    text: 'Choose Play on LAN. One player hosts a melee map. Everyone else picks the game from the list and clicks Join. The map transfers automatically.',
  },
  {
    title: 'Playing over the internet?',
    text: 'Ask the host for a server address and a one-time invitation. Connect, create your account and open Play to join a lobby.',
  },
]

export const FEATURES = [
  {
    title: 'Selection and shortcuts',
    items: [
      {
        name: 'Larger groups',
        text: 'Hosts set a limit of 12 to 48 units for drag selection, double-clicks and control groups. Every portrait stays clickable.',
      },
      {
        name: 'Camera',
        text: 'Double-tap a group number to center the view on it. In HD, the map fills ultrawide screens. With wider view on, use the mouse wheel to zoom from 1× to 2×.',
      },
      {
        name: 'Hotkeys',
        text: 'F2 selects your army. F3 finds the next idle worker. Tab cycles through unit types in your selection.',
      },
      {
        name: 'Worker count',
        text: 'Your worker total appears to the right of supply. Click the idle count above the minimap to jump to an idle worker.',
      },
      {
        name: 'Personal controls',
        text: 'Press F10 during a match to turn individual controls off or back on within the host’s rules.',
      },
    ],
  },
  {
    title: 'Buildings and production',
    items: [
      {
        name: 'Multiple buildings',
        text: 'Select several buildings and train units together. Orders go to the shortest queue and upgrades go to a free building.',
      },
      {
        name: 'Zerg larvae',
        text: 'Double-click a Hatchery, Lair or Hive to select all three types on screen. Press S to select their larvae.',
      },
      {
        name: 'Auto-mine',
        text: 'Rally a building to a mineral patch or gas building. New workers start gathering there as soon as they arrive.',
      },
    ],
  },
  {
    title: 'Replays and disconnects',
    items: [
      {
        name: 'Take control',
        text: 'In a recording made with recovery enabled, pick a time before anyone left and start a new game from that point. This feature is experimental.',
      },
      {
        name: 'Disconnect timer',
        text: 'Give a disconnected player up to five minutes to recover their connection before a drop, up from 45 seconds.',
      },
    ],
  },
  {
    title: 'Servers, accounts and updates',
    items: [
      {
        name: 'LAN play',
        text: 'Play with two to eight people on your local network. The host’s PC runs the match. No account, server setup or port forwarding needed.',
      },
      {
        name: 'Private servers',
        text: 'Accounts require an invitation. Only members can open recordings and their links. Each server has its own accounts and the launcher remembers your server addresses.',
      },
      {
        name: 'Connections',
        text: 'Unspire encrypts connections. Servers signed by the Unspire authority need no extra certificate setup on players’ PCs.',
      },
      {
        name: 'Friends',
        text: 'Add a friend by name, chat in a channel or send a whisper from the main menu. Play opens the lobby browser.',
      },
      {
        name: 'Updates',
        text: 'When your server offers a new release, Unspire checks its signature and lets you update between games. The launcher reconnects after installation.',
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

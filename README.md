# Unspire

Unspire is a private multiplayer server and Windows launcher for StarCraft: Remastered. Each player
needs their own installation of StarCraft: Remastered; Unspire does not include the game or connect
to Battle.net.

On the same local network, choose **Play on LAN**. One player hosts a melee map and the other
players select **Join**. Unspire discovers games and transfers the map directly, without an
account or a separate server. See [LAN play](deployment/unspire/README.md#play-on-lan).

On a private server, hosts can switch between Classic and Casual, set a 12–48 unit limit, and choose individual
controls. Players can toggle available controls in the F10 menu. Replay continuation is
experimental. Temporary disconnects can reconnect, but a crashed game cannot yet rejoin in place.

[Server setup and controls](deployment/unspire/README.md) · [Download](https://unspire.phaise.com) · [Releases](https://github.com/saad780/unspire/releases)

Windows builds are experimental and unsigned.

## Developer setup

See our [getting started](./docs/GETTING_STARTED.md) guide for information on initial developer setup.

## Developer workflow

### Running the server

```
pnpm run start-server
```

The server will automatically rebuild the necessary client JavaScript files as they change. If you make
changes to the server files, you'll need to restart the server manually.

### Running the standalone application

The standalone has two development components: a development server that rebuilds and hot-reloads client
JavaScript files, and the Electron application itself (that loads and uses these files). Both must be
running for things to work correctly.

To run the development server, use:

```
pnpm run dev
```

To run the app, use:

```
pnpm run app
```

This setup will automatically rebuild and reload for any client changes you make. If you make changes to
things in the `app` folder, you'll need to close and restart the app (using the above command) for them to
take effect.

### Running multiple instances of the standalone application

To test the multiplayer aspect of the project, whether that's in the application or in an actual game, you
can start multiple instances of the application with the different sessions by using the `SB_SESSION`
environment variable. By default, the name of the session is simply `session`. So if you want to start an
additional instance of the standalone application, you can set the environment variable `SB_SESSION` to
anything other than the default name in a new console window. Eg., on Windows:

```
set SB_SESSION=session1
```

Note that the app supports multiple instances of StarCraft running at the same time, so you can even
start a game with two different accounts if you need to test something in the game.

### Running the game

In order to actually run the game through the standalone application, you need to ensure
that you successfully built the Rust code as explained in the [getting started](./docs/GETTING_STARTED.md)
guide.

## Project structure

The project is broken down into several big pieces, located in these folders:

- **app**: the standalone Electron application (main process)
- **client**: all of the client-side code which is used by the standalone application and the website client
- **game**: Rust code related to the game
- **server**: the server-side code including all the HTTP API handlers and WebSocket API handlers
- **server-rs**: a Rust-based GraphQL server used for some APIs

There are also some other important folders:

- **assets**: contains source assets for our graphics
- **common**: code that is shared between `app`, `client`, and `server`
- **integration**: contains end-to-end tests for the client + server together (run with `run-integration-tests.bat`)

## License

Code in this repository is generally licensed under [MIT](LICENSE). Some assets and third-party
components have their own license notices, which are available next to those assets in this
repository.

## Credits

Unspire is built on [ShieldBattery](https://github.com/ShieldBattery/ShieldBattery), which is
licensed under the [MIT license](LICENSE) (Copyright (c) 2016 Travis Collins). Installed copies of
the app include this license as `LICENSE-ShieldBattery.txt`.

Replay continuation builds on
[WillemKauf’s prototype](https://github.com/WillemKauf/ShieldBattery/tree/2a711c8d6b01014f1d9fcd25914da6fbc423381c).

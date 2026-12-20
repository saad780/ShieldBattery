# unspire.phaise.com

The Unspire website: home (download, features, getting started), changelog and credits. A Node server
with no dependencies and no browser scripts. Builds, downloads and the changelog come from the
fork's GitHub releases tagged `unspire-<version>-<commit>`, which the build pipeline publishes for
every commit that changes the app (cached for five minutes). The credits page lists every package
from the newest build's `third-party.json`; edit `content.mjs` for the features and credits text.

Run it locally with `node server.mjs` (port 8080, or `PORT`). `UNSPIRE_PREVIEW_BUILDS=<file.json>`
renders a list of builds from a file instead of GitHub, for previewing. The site is deployed from
this directory by its Dockerfile.

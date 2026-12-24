# unspire.phaise.com

The Unspire website: home (download, features, getting started), changelog and credits. A Node server
with no dependencies and no browser scripts. Builds, downloads and the changelog come from the
fork's GitHub releases tagged `unspire-<version>-<commit>`, which the build pipeline publishes for
every commit that changes the app (cached for five minutes). The credits page lists every package
from the newest build's `third-party.json`; edit `content.mjs` for the features and credits text.

Run it locally with `node server.mjs` (port 8080, or `PORT`). `UNSPIRE_PREVIEW_BUILDS=<file.json>`
renders a list of builds from a file instead of GitHub, for previewing. The site is deployed from
this directory by its Dockerfile.

Run `node --test pages.test.mjs` from this directory to check the release display, fallback pages,
credits and local assets. The site runs directly from the files in this folder.

The map artwork is from `server/public/images/static-news` (ashworld0, ice0, jungle0 and space1).
Race icons come from `client/icons/starcraft` with the launcher colors from `client/styles/colors.ts`.
The HUD previews are 1600×800 WebP captures with Race art enabled, the console set to 100% and a
worker selected. The WOFF2 files are Latin subsets of the variable fonts in `game/files/fonts`.
Keep the license files alongside the web fonts.

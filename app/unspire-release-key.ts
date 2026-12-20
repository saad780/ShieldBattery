/**
 * The public half of the Unspire release key. The updater installs an update only when its manifest
 * carries this key's signature, whichever server offered it, so running a server never lets anyone
 * push software to the players who connect to it. The key that signs stays with the operator
 * (deployment/unspire/release.mjs).
 */
export const UNSPIRE_RELEASE_KEY_PEM = `
-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAM/PD85xxmYkHETjJHyYHMONKuWpV8HnF5KuDU/OBTm4=
-----END PUBLIC KEY-----
`

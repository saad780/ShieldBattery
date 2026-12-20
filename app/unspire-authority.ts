/**
 * The Unspire authority's certificate. The authority signs Unspire servers' HTTPS certificates, so a
 * player connects to any server it signed without placing a certificate file first. Only this
 * public certificate ships; the key that signs stays with the operator (deployment/unspire/
 * authority.mjs). The game DLL reads this same block (game/src/http.rs), so the launcher and the
 * game always trust the same authority.
 */
export const UNSPIRE_AUTHORITY_PEM = `
-----BEGIN CERTIFICATE-----
MIIBpDCCAUmgAwIBAgIUF4H9EXt+jDOjBIA+7Lh3E/K78o0wCgYIKoZIzj0EAwIw
LjEQMA4GA1UECgwHVW5zcGlyZTEaMBgGA1UEAwwRVW5zcGlyZSBBdXRob3JpdHkw
HhcNMjYxMjIwMDA1MzA3WhcNNDYxMjIwMDA1MzA3WjAuMRAwDgYDVQQKDAdVbnNw
aXJlMRowGAYDVQQDDBFVbnNwaXJlIEF1dGhvcml0eTBZMBMGByqGSM49AgEGCCqG
SM49AwEHA0IABOOSrNVuDAaoK9D7PGu0IdSSntesntesOMEEXKOfJ0N7WxOYcH1z
dvBm2Z2YqjLwLZm2cPVijIXME4ue/ftWw/2jRTBDMBIGA1UdEwEB/wQIMAYBAf8C
AQAwDgYDVR0PAQH/BAQDAgEGMB0GA1UdDgQWBBTmIcldPU5H2KdcRV5wkJpgE9vo
STAKBggqhkjOPQQDAgNJADBGAiEA7HSeeYaJ86DpJ0KSjrRdkIiUX7gK0RHXk6Wh
/jpl05oCIQCbEQdWklDS+Wnxq4sDoUVKS+YTB/eascQYti70xaShaQ==
-----END CERTIFICATE-----
`

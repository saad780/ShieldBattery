//! The DLL's HTTP client for talking to the ShieldBattery server.
//!
//! Only a few things go over HTTP from in here — the map preview, replay upload, rollback statistics
//! and the netcode re-home request — so this is a small hand-rolled client over hyper rather than a
//! full-featured one. It covers exactly what those calls need: TLS, a response body limit, gzip
//! decoding (the server compresses responses), `multipart/form-data` for the replay upload, and
//! HTTP proxies.
//!
//! Requests always carry the `Origin` the server's origin check expects, and always run under a
//! caller-supplied timeout — a request that hangs would otherwise keep a game-thread task alive
//! well past the point the result matters.

use std::io::Read;
use std::sync::{LazyLock, OnceLock};
use std::time::Duration;

use bytes::Bytes;
use http_body_util::{BodyExt, Full, Limited};
use hyper::header::{
    ACCEPT_ENCODING, CONTENT_ENCODING, CONTENT_LENGTH, CONTENT_TYPE, HeaderValue, ORIGIN,
};
use hyper::{Method, Request, StatusCode, Uri};
use hyper_rustls::{HttpsConnector, HttpsConnectorBuilder};
use hyper_util::client::legacy::Client;
use hyper_util::rt::TokioExecutor;
use quick_error::quick_error;
use serde::Serialize;
use serde::de::DeserializeOwned;

use rally_point_client::transport::rustls::{
    ClientConfig, RootCertStore, pki_types::CertificateDer,
};

use crate::http_proxy::ProxyConnector;

/// Sent as `Origin` on every request; the server's origin check requires it for API calls that
/// don't come from a browser.
const GAME_ORIGIN: &str = "shieldbattery://game";

/// Bound the memory used by responses, including the JPEG preview on the loading screen.
const MAX_RESPONSE_BYTES: usize = 1024 * 1024;

quick_error! {
    #[derive(Debug)]
    pub enum Error {
        Timeout {
            display("request timed out")
        }
        Uri(err: hyper::http::Error) {
            display("couldn't build request: {}", err)
            from()
        }
        InvalidUri(err: hyper::http::uri::InvalidUri) {
            display("invalid url: {}", err)
            from()
        }
        Transport(err: hyper_util::client::legacy::Error) {
            display("request failed: {}", err)
            from()
        }
        Body(err: Box<dyn std::error::Error + Send + Sync>) {
            display("couldn't read response: {}", err)
        }
        /// A non-success response. `code` is the `code` field of its JSON body, which is how the
        /// server names which of an endpoint's refusals this is.
        Status(status: StatusCode, code: Option<String>) {
            display("server returned HTTP {}{}", status, code.as_ref().map(|c| format!(" ({c})")).unwrap_or_default())
        }
        Json(err: serde_json::Error) {
            display("couldn't parse response: {}", err)
            from()
        }
        Serialize(err: serde_json::Error) {
            display("couldn't serialize request: {}", err)
        }
    }
}

type HyperClient = Client<HttpsConnector<ProxyConnector>, Full<Bytes>>;

/// Shared across every request so connections (and the proxy lookup behind them) are reused.
static CLIENT: LazyLock<HyperClient> = LazyLock::new(|| {
    let https = HttpsConnectorBuilder::new()
        .with_webpki_roots()
        // Dev servers are plain http on localhost, production is https.
        .https_or_http()
        .enable_http1()
        .wrap_connector(ProxyConnector::new());
    Client::builder(TokioExecutor::new()).build(https)
});

// A private server's certificate is trusted when the Unspire authority signed it, or when it is the
// certificate placed for this IP (or, with none placed, one the public authorities vouch for).
// rustls still validates the IP, validity and server authentication on every new connection.
static PRIVATE_SERVER: OnceLock<(Uri, HyperClient)> = OnceLock::new();

/// The source the app reads the Unspire authority's certificate from, so the launcher and the game
/// always trust the same authority.
const UNSPIRE_AUTHORITY_SOURCE: &str = include_str!("../../app/unspire-authority.ts");

/// The DER of the first PEM certificate in `text`.
fn pem_certificate(text: &str) -> Option<Vec<u8>> {
    use base64::Engine;
    const BEGIN: &str = "-----BEGIN CERTIFICATE-----";
    const END: &str = "-----END CERTIFICATE-----";
    let start = text.find(BEGIN)? + BEGIN.len();
    let len = text[start..].find(END)?;
    let body: String = text[start..start + len]
        .chars()
        .filter(|c| !c.is_ascii_whitespace())
        .collect();
    base64::engine::general_purpose::STANDARD.decode(body).ok()
}

/// What a private server's certificate is checked against: the Unspire authority, which vouches for
/// any server it signed, and the certificate placed for the server (`pinned`) or, with none placed,
/// the public authorities. `None` if the placed certificate can't be used.
fn private_roots(pinned: Option<Vec<u8>>) -> Option<RootCertStore> {
    let mut store = RootCertStore::empty();
    match pinned {
        Some(cert) => {
            if store.add(CertificateDer::from(cert)).is_err() {
                error!("Invalid private server certificate");
                return None;
            }
        }
        None => store.extend(webpki_roots::TLS_SERVER_ROOTS.iter().cloned()),
    }
    let authority = pem_certificate(UNSPIRE_AUTHORITY_SOURCE)
        .is_some_and(|der| store.add(CertificateDer::from(der)).is_ok());
    if !authority {
        error!("Invalid Unspire authority certificate");
    }
    Some(store)
}

pub fn configure_private_server(origin: &str, route: Option<std::net::Ipv4Addr>) {
    let Ok(uri) = origin.parse::<Uri>() else {
        return;
    };
    let Some(host) = uri.host() else {
        return;
    };
    if uri.scheme_str() != Some("https") || host.parse::<std::net::Ipv4Addr>().is_err() {
        return;
    }
    let Some(home) = std::env::var_os("USERPROFILE") else {
        return;
    };
    // `.rallyroom` holds certificates placed for builds released under the RallyRoom name. The
    // app pins from the same folders in the same order (app/rally-trust.ts), so both sides always
    // trust the same certificate.
    let home = std::path::PathBuf::from(home);
    let mut cert = None;
    for folder in [".unspire", ".rallyroom"] {
        match std::fs::read(home.join(folder).join(format!("{host}.der"))) {
            Ok(bytes) => {
                cert = Some(bytes);
                break;
            }
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
            Err(_) => return,
        }
    }
    let Some(store) = private_roots(cert) else {
        return;
    };
    let config = ClientConfig::builder()
        .with_root_certificates(store)
        .with_no_client_auth();
    let mut transport = ProxyConnector::new();
    if let Some(lan) = route.filter(|ip| ip.is_private()) {
        transport.set_private_route(lan, uri.port_u16().unwrap_or(443));
    }
    let connector = HttpsConnectorBuilder::new()
        .with_tls_config(config)
        .https_only()
        .enable_http1()
        .wrap_connector(transport);
    let client = Client::builder(TokioExecutor::new()).build(connector);
    let _ = PRIVATE_SERVER.set((uri, client));
}

// Each game runs in its own process. Give the renderer only bytes and a local cache key so an
// image loader error can never display a signed URL or the private server address.
static MAP_PREVIEW: OnceLock<Option<std::sync::Arc<[u8]>>> = OnceLock::new();

pub fn map_preview_pending() -> bool {
    MAP_PREVIEW.get().is_none()
}

pub fn map_preview() -> Option<std::sync::Arc<[u8]>> {
    MAP_PREVIEW.get().cloned().flatten()
}

fn preview_uri(origin: &str, url: &str) -> Option<Uri> {
    let origin: Uri = origin.parse().ok()?;
    let uri: Uri = url.parse().ok()?;
    (matches!(uri.scheme_str(), Some("https" | "http"))
        && uri.scheme() == origin.scheme()
        && uri.authority() == origin.authority()
        && uri.path().starts_with("/files/map_images/"))
    .then_some(uri)
}

/// Start fetching without holding up game initialization. Use the same pinned client as game
/// results, since the general-purpose egui HTTP loader doesn't know the server certificate.
pub fn preload_map_preview(origin: &str, urls: [Option<&str>; 3]) {
    let previews: Vec<_> = urls
        .into_iter()
        .flatten()
        .filter_map(|url| preview_uri(origin, url))
        .collect();
    tokio::spawn(async move {
        // A missing file at one resolution should not cost the whole countdown.
        let timeout = Duration::from_secs(2);
        for uri in previews {
            let request = Request::get(uri)
                .header(ORIGIN, HeaderValue::from_static(GAME_ORIGIN))
                .body(Full::new(Bytes::new()))
                .expect("valid map preview request");
            match tokio::time::timeout(timeout, send(request, timeout)).await {
                Ok(Ok(bytes)) if bytes.starts_with(&[0xff, 0xd8, 0xff]) => {
                    let _ = MAP_PREVIEW.set(Some(bytes.as_ref().into()));
                    debug!(
                        "Loading screen received map preview ({} bytes)",
                        bytes.len()
                    );
                    return;
                }
                Ok(Err(_)) => debug!("Map preview request failed"),
                Ok(Ok(_)) => debug!("Map preview was not a JPEG"),
                Err(_) => debug!("Map preview timed out"),
            }
        }
        let _ = MAP_PREVIEW.set(None);
        warn!("Map preview unavailable");
    });
}

/// A `multipart/form-data` part: either a plain text field or a file with a name and content type.
pub enum Part {
    Text {
        name: &'static str,
        value: String,
    },
    File {
        name: &'static str,
        file_name: String,
        content_type: &'static str,
        data: Bytes,
    },
}

/// POSTs `body` as JSON and deserializes the response.
pub async fn post_json<Req: Serialize, Res: DeserializeOwned>(
    url: &str,
    body: &Req,
    timeout: Duration,
) -> Result<Res, Error> {
    let body = serde_json::to_vec(body).map_err(Error::Serialize)?;
    let request = base_request(url)?
        .header(CONTENT_TYPE, "application/json")
        .body(Full::new(Bytes::from(body)))?;
    let bytes = send(request, timeout).await?;
    Ok(serde_json::from_slice(&bytes)?)
}

/// POSTs `body` as JSON, discarding the response body.
pub async fn post_json_ignoring_response<Req: Serialize>(
    url: &str,
    body: &Req,
    timeout: Duration,
) -> Result<(), Error> {
    let body = serde_json::to_vec(body).map_err(Error::Serialize)?;
    let request = base_request(url)?
        .header(CONTENT_TYPE, "application/json")
        .body(Full::new(Bytes::from(body)))?;
    send(request, timeout).await?;
    Ok(())
}

/// POSTs `parts` as `multipart/form-data`, discarding the response body. Used for the replay
/// upload, whose response carries nothing the game needs.
pub async fn post_multipart(url: &str, parts: Vec<Part>, timeout: Duration) -> Result<(), Error> {
    let (content_type, body) = multipart::encode(parts);
    let request = base_request(url)?
        .header(CONTENT_TYPE, content_type)
        .header(CONTENT_LENGTH, body.len())
        .body(Full::new(body))?;
    send(request, timeout).await?;
    Ok(())
}

fn base_request(url: &str) -> Result<hyper::http::request::Builder, Error> {
    let uri: Uri = url.parse()?;
    Ok(Request::builder()
        .method(Method::POST)
        .uri(uri)
        .header(ORIGIN, HeaderValue::from_static(GAME_ORIGIN))
        // The server gzips responses; ask for it and decode below.
        .header(ACCEPT_ENCODING, HeaderValue::from_static("gzip")))
}

/// Sends a request under `timeout`, checking the status and decoding the body.
async fn send(request: Request<Full<Bytes>>, timeout: Duration) -> Result<Bytes, Error> {
    let client = PRIVATE_SERVER
        .get()
        .filter(|(origin, _)| {
            request.uri().scheme() == origin.scheme()
                && request.uri().authority() == origin.authority()
        })
        .map_or(&*CLIENT, |(_, client)| client);
    let response = tokio::time::timeout(timeout, client.request(request))
        .await
        .map_err(|_| Error::Timeout)??;

    let status = response.status();
    let gzipped = response
        .headers()
        .get(CONTENT_ENCODING)
        .is_some_and(|value| value.as_bytes().eq_ignore_ascii_case(b"gzip"));

    let body = Limited::new(response.into_body(), MAX_RESPONSE_BYTES)
        .collect()
        .await
        .map_err(Error::Body)?
        .to_bytes();

    // Check the status only after draining the body, so the connection can go back to the pool.
    if !status.is_success() {
        // The refusal is the error either way; a body that won't decode only loses its code.
        let body = if gzipped {
            decode_gzip(body).unwrap_or_default()
        } else {
            body
        };
        return Err(Error::Status(status, error_code(&body)));
    }

    if gzipped { decode_gzip(body) } else { Ok(body) }
}

/// The `code` an error response's JSON body carries, if it is JSON and carries one.
fn error_code(body: &[u8]) -> Option<String> {
    #[derive(serde::Deserialize)]
    struct ErrorBody {
        code: Option<String>,
    }
    serde_json::from_slice::<ErrorBody>(body).ok()?.code
}

fn decode_gzip(body: Bytes) -> Result<Bytes, Error> {
    let mut decoded = Vec::new();
    flate2::read::GzDecoder::new(body.as_ref())
        .take(MAX_RESPONSE_BYTES as u64)
        .read_to_end(&mut decoded)
        .map_err(|e| Error::Body(Box::new(e)))?;
    Ok(Bytes::from(decoded))
}

mod multipart {
    use bytes::{BufMut, Bytes, BytesMut};

    use super::Part;

    /// Encodes `parts` into a `multipart/form-data` body, returning the `Content-Type` value (which
    /// carries the boundary) alongside it.
    pub fn encode(parts: Vec<Part>) -> (String, Bytes) {
        let boundary = boundary(&parts);
        let mut body = BytesMut::new();
        for part in &parts {
            body.put_slice(b"--");
            body.put_slice(boundary.as_bytes());
            body.put_slice(b"\r\n");
            match part {
                Part::Text { name, value } => {
                    body.put_slice(
                        format!("Content-Disposition: form-data; name=\"{name}\"\r\n\r\n")
                            .as_bytes(),
                    );
                    body.put_slice(value.as_bytes());
                }
                Part::File {
                    name,
                    file_name,
                    content_type,
                    data,
                } => {
                    body.put_slice(
                        format!(
                            "Content-Disposition: form-data; name=\"{name}\"; \
                             filename=\"{file_name}\"\r\nContent-Type: {content_type}\r\n\r\n"
                        )
                        .as_bytes(),
                    );
                    body.put_slice(data);
                }
            }
            body.put_slice(b"\r\n");
        }
        body.put_slice(b"--");
        body.put_slice(boundary.as_bytes());
        body.put_slice(b"--\r\n");

        (
            format!("multipart/form-data; boundary={boundary}"),
            body.freeze(),
        )
    }

    /// Builds a boundary that appears nowhere in the parts' contents.
    ///
    /// A boundary that collides with the payload would corrupt the upload, and the replay bytes are
    /// arbitrary binary, so a random value alone isn't enough of a guarantee — this checks and
    /// re-rolls. In practice the first candidate always wins.
    fn boundary(parts: &[Part]) -> String {
        loop {
            let candidate = format!("--shieldbattery-{}", random_hex());
            if !parts
                .iter()
                .any(|part| contains(part, candidate.as_bytes()))
            {
                return candidate;
            }
        }
    }

    fn contains(part: &Part, needle: &[u8]) -> bool {
        let haystack = match part {
            Part::Text { value, .. } => value.as_bytes(),
            Part::File { data, .. } => data.as_ref(),
        };
        haystack
            .windows(needle.len())
            .any(|window| window == needle)
    }

    fn random_hex() -> String {
        let mut bytes = [0u8; 16];
        getrandom::fill(&mut bytes).expect("no OS randomness available");
        bytes.iter().map(|b| format!("{b:02x}")).collect()
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        fn body_string(parts: Vec<Part>) -> (String, String) {
            let (content_type, body) = encode(parts);
            (
                content_type,
                String::from_utf8(body.to_vec()).expect("test bodies are utf8"),
            )
        }

        #[test]
        fn text_parts_are_delimited_by_the_boundary_from_the_content_type() {
            let (content_type, body) = body_string(vec![
                Part::Text {
                    name: "userId",
                    value: "27".into(),
                },
                Part::Text {
                    name: "resultCode",
                    value: "abcd".into(),
                },
            ]);
            let boundary = content_type
                .strip_prefix("multipart/form-data; boundary=")
                .expect("content type carries the boundary");

            assert!(body.starts_with(&format!("--{boundary}\r\n")));
            assert!(body.ends_with(&format!("--{boundary}--\r\n")));
            assert!(body.contains("Content-Disposition: form-data; name=\"userId\"\r\n\r\n27\r\n"));
            assert!(
                body.contains(
                    "Content-Disposition: form-data; name=\"resultCode\"\r\n\r\nabcd\r\n"
                )
            );
        }

        #[test]
        fn a_file_part_carries_its_filename_and_content_type() {
            let (_, body) = body_string(vec![Part::File {
                name: "replay",
                file_name: "game.rep".into(),
                content_type: "application/octet-stream",
                data: Bytes::from_static(b"replay bytes"),
            }]);

            assert!(body.contains(
                "Content-Disposition: form-data; name=\"replay\"; filename=\"game.rep\"\r\n\
                 Content-Type: application/octet-stream\r\n\r\nreplay bytes\r\n"
            ));
        }

        #[test]
        fn binary_data_survives_encoding_unchanged() {
            let data: Vec<u8> = (0..=255u8).collect();
            let (content_type, body) = encode(vec![Part::File {
                name: "replay",
                file_name: "game.rep".into(),
                content_type: "application/octet-stream",
                data: Bytes::from(data.clone()),
            }]);
            let boundary = content_type
                .strip_prefix("multipart/form-data; boundary=")
                .unwrap();

            // The payload appears verbatim, and the trailing delimiter still follows it.
            let start = body
                .windows(data.len())
                .position(|window| window == data.as_slice())
                .expect("payload is present unmodified");
            let tail = &body[start + data.len()..];
            assert_eq!(tail, format!("\r\n--{boundary}--\r\n").as_bytes());
        }

        #[test]
        fn the_boundary_never_collides_with_part_contents() {
            // Force the collision path by seeding a part with a value that starts like a boundary;
            // whatever gets chosen must not appear inside the content.
            let planted = "--shieldbattery-00112233445566778899aabbccddeeff".to_string();
            let (content_type, body) = encode(vec![Part::Text {
                name: "planted",
                value: planted.clone(),
            }]);
            let boundary = content_type
                .strip_prefix("multipart/form-data; boundary=")
                .unwrap();

            assert_ne!(boundary, planted);
            // The delimiter occurrences are exactly the ones encode() wrote (open + close).
            let occurrences = body
                .windows(boundary.len())
                .filter(|window| *window == boundary.as_bytes())
                .count();
            assert_eq!(occurrences, 2);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_error_body_yields_its_code() {
        assert_eq!(
            error_code(br#"{"code":"AlreadyReported"}"#).as_deref(),
            Some("AlreadyReported")
        );
        assert_eq!(error_code(br#"{"message":"nope"}"#), None);
        assert_eq!(error_code(b"Not Found"), None);
        assert_eq!(error_code(b""), None);
    }
}

#[test]
fn map_preview_only_requests_the_configured_servers_map_images() {
    let origin = "https://example.test:5555";
    let url = "https://example.test:5555/files/map_images/test-1024.jpg?expires=1&v=2";
    assert_eq!(preview_uri(origin, url).unwrap().to_string(), url);
    assert!(preview_uri(origin, &url.replace("https:", "http:")).is_none());
    assert!(preview_uri(origin, &url.replace("5555", "4444")).is_none());
    assert!(preview_uri(origin, &url.replace("example.test", "other.test")).is_none());
    assert!(preview_uri(origin, &url.replace("/files/map_images/", "/api/")).is_none());
}

#[cfg(test)]
mod authority_tests {
    use std::net::Ipv4Addr;
    use std::sync::Arc;

    use rally_point_client::transport::rustls::client::WebPkiServerVerifier;
    use rally_point_client::transport::rustls::client::danger::ServerCertVerifier;
    use rally_point_client::transport::rustls::pki_types::{ServerName, UnixTime};

    use super::*;

    /// A server certificate the real Unspire authority signed for a documentation address, in the
    /// profile deployment/unspire/authority.mjs issues. Valid from 2026-12-20 to 2028-12-19.
    fn sample_server() -> CertificateDer<'static> {
        CertificateDer::from(
            pem_certificate(include_str!("../../app/testdata/unspire-sample-server.pem")).unwrap(),
        )
    }

    fn verifies(roots: RootCertStore, ip: [u8; 4], at_secs: u64) -> bool {
        let verifier = WebPkiServerVerifier::builder(Arc::new(roots))
            .build()
            .unwrap();
        let name = ServerName::IpAddress(Ipv4Addr::from(ip).into());
        let at = UnixTime::since_unix_epoch(Duration::from_secs(at_secs));
        verifier
            .verify_server_cert(&sample_server(), &[], &name, &[], at)
            .is_ok()
    }

    /// 2027-01-15, inside the sample's validity.
    const DURING: u64 = 1_800_000_000;
    /// 2029-01-01, after it.
    const AFTER: u64 = 1_861_920_000;

    #[test]
    fn the_built_in_authority_parses() {
        let der = pem_certificate(UNSPIRE_AUTHORITY_SOURCE).unwrap();
        let mut store = RootCertStore::empty();
        assert!(store.add(CertificateDer::from(der)).is_ok());
    }

    #[test]
    fn the_unspire_authority_vouches_for_a_server_it_signed_with_or_without_a_placed_certificate() {
        assert!(verifies(
            private_roots(None).unwrap(),
            [192, 0, 2, 5],
            DURING
        ));
        // A certificate placed for the server from before it was signed by the authority.
        let placed = rcgen::generate_simple_self_signed(vec!["192.0.2.5".into()])
            .unwrap()
            .cert
            .der()
            .to_vec();
        assert!(verifies(
            private_roots(Some(placed)).unwrap(),
            [192, 0, 2, 5],
            DURING
        ));
    }

    #[test]
    fn the_unspire_authority_vouches_only_for_the_address_and_dates_it_signed() {
        assert!(!verifies(
            private_roots(None).unwrap(),
            [192, 0, 2, 6],
            DURING
        ));
        assert!(!verifies(
            private_roots(None).unwrap(),
            [192, 0, 2, 5],
            AFTER
        ));
    }

    #[test]
    fn without_the_authority_a_server_it_signed_is_not_trusted() {
        let mut store = RootCertStore::empty();
        store.extend(webpki_roots::TLS_SERVER_ROOTS.iter().cloned());
        assert!(!verifies(store, [192, 0, 2, 5], DURING));
    }
}

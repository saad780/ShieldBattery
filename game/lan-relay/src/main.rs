//! A single match owned by the host launcher. No coordinator, persistent credentials,
//! external endpoints or game traffic through Electron. Closing stdin ends the match.
use std::collections::HashSet;
use std::io::{self, BufRead, Write};
use std::net::Ipv4Addr;
use std::sync::Arc;
use std::time::{SystemTime, UNIX_EPOCH};

use base64::prelude::*;
use rally_point_client::proto::control::{BufferBounds, TenantId};
use rally_point_client::proto::ids::{SessionId, SlotId};
use rally_point_client::proto::token::{
    ClientPublicKey, ExpiresAt, KeyId, SIGNATURE_LEN, Signature, SignedToken, TokenClaims,
};
use rally_point_client::transport::{noq, quic, rustls::pki_types::PrivateKeyDer};
use rally_point_relay::auth::Registry;
use rally_point_relay::consensus::{Authority, MakerSync};
use rally_point_relay::key::SessionKey;
use rally_point_relay::{mesh::MeshState, server};
use ring::rand::{SecureRandom, SystemRandom};
use ring::signature::{Ed25519KeyPair, KeyPair};
use serde::{Deserialize, Serialize};

type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;
const SERVER_NAME: &str = "localhost";

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Request {
    bind: Ipv4Addr,
    players: Vec<String>,
}

#[derive(Serialize)]
struct Match {
    port: u16,
    cert: String,
    tokens: Vec<String>,
}

fn start(request: Request) -> Result<(Match, noq::Endpoint)> {
    if !(request.bind.is_private() || request.bind.is_link_local() || request.bind.is_loopback()) {
        return Err("A LAN address is required".into());
    }
    if !(2..=8).contains(&request.players.len()) {
        return Err("Invalid roster size".into());
    }
    let rng = SystemRandom::new();
    let mut id = [0u8; 8];
    rng.fill(&mut id).map_err(|_| "Random source failed")?;
    let session = SessionKey {
        tenant: TenantId("lan".into()),
        session: SessionId(u64::from_le_bytes(id)),
    };
    let signing = Ed25519KeyPair::generate_pkcs8(&rng).map_err(|_| "Key generation failed")?;
    let signer = Ed25519KeyPair::from_pkcs8(signing.as_ref()).map_err(|_| "Invalid key")?;
    let kid = KeyId("host".into());
    let mut registry = Registry::new();
    registry.insert(
        kid.clone(),
        session.tenant.clone(),
        signer.public_key().as_ref().try_into()?,
    );
    let expires = ExpiresAt(SystemTime::now().duration_since(UNIX_EPOCH)?.as_secs() + 86400);
    let mut keys = HashSet::new();
    let mut tokens = Vec::new();
    for (index, player) in request.players.iter().enumerate() {
        let public = BASE64_STANDARD.decode(player)?.as_slice().try_into()?;
        if !keys.insert(public) {
            return Err("Duplicate player".into());
        }
        let claims = TokenClaims::new(
            session.tenant.clone(),
            session.session,
            SlotId(index as u8),
            expires,
            ClientPublicKey(public),
        );
        let mut token = SignedToken::from_parts(kid.clone(), claims, Signature([0; SIGNATURE_LEN]));
        let mut message = Vec::new();
        token.signed_message(&mut message)?;
        token.signature = Signature(signer.sign(&message).as_ref().try_into()?);
        tokens.push(BASE64_STANDARD.encode(token.encode()?));
    }

    let mesh = MeshState::default();
    let makers = &mesh.session.decision_makers;
    makers.require_descriptors();
    let slots: HashSet<_> = (0..tokens.len() as u8).map(SlotId).collect();
    // The one-hop authority measures the connected players before frame zero. It can
    // grow the pipe for Wi-Fi jitter, then shrink it down to one turn on a quiet LAN.
    let _ = makers.sync_maker(
        &session,
        MakerSync {
            expected_slots: slots.clone(),
            homed_slots: slots,
            ..MakerSync::new(BufferBounds::new(1, 8)?, Authority::SelfRelay)
        },
    );
    makers.set_session_shape(&session, None, true);

    let identity = rcgen::generate_simple_self_signed(vec![SERVER_NAME.to_owned()])?;
    let cert = identity.cert.der().clone();
    let private = PrivateKeyDer::try_from(identity.signing_key.serialize_der())?;
    let config = quic::server_config(vec![cert.clone()], private)?;
    let endpoint = noq::Endpoint::server(config, (request.bind, 0).into())?;
    let info = Match {
        port: endpoint.local_addr()?.port(),
        cert: BASE64_STANDARD.encode(cert),
        tokens,
    };
    tokio::spawn(server::serve(
        endpoint.clone(),
        Arc::new(registry),
        Arc::default(),
        mesh,
        None,
    ));
    Ok((info, endpoint))
}

fn main() -> Result<()> {
    if std::env::args().nth(1).as_deref() == Some("identity") {
        // The launcher reads the ephemeral lobby certificate through a private pipe.
        let identity = rcgen::generate_simple_self_signed(vec![SERVER_NAME.to_owned()])?;
        println!(
            "{}",
            serde_json::json!({
                "cert": identity.cert.pem(),
                "key": identity.signing_key.serialize_pem(),
            })
        );
        return Ok(());
    }
    let mut input = io::stdin().lock();
    let mut line = String::new();
    input.read_line(&mut line)?;
    let runtime = tokio::runtime::Builder::new_multi_thread()
        .worker_threads(2)
        .enable_all()
        .build()?;
    let _guard = runtime.enter();
    let (info, endpoint) = start(serde_json::from_str(&line)?)?;
    println!("{}", serde_json::to_string(&info)?);
    io::stdout().flush()?;
    line.clear();
    input.read_line(&mut line)?;
    endpoint.close(0u32.into(), b"lobby closed");
    Ok(())
}

#[cfg(test)]
mod tests;

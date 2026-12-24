use super::*;
use rally_point_client::proto::messages::Payload;
use rally_point_client::transport::rustls;
use rally_point_client::{ClientEndpoint, Identity, LinkDriver};
use std::net::SocketAddr;
use std::sync::atomic::{AtomicUsize, Ordering};
use tokio::net::UdpSocket;
use tokio::time::{Duration, sleep, timeout};

#[test]
fn reject_public_bindings_and_invalid_rosters() {
    let two = vec![BASE64_STANDARD.encode([1; 32]); 2];
    for (bind, players) in [
        (Ipv4Addr::UNSPECIFIED, two.clone()),
        (Ipv4Addr::new(203, 0, 113, 5), two.clone()),
        (Ipv4Addr::LOCALHOST, two),
        (Ipv4Addr::LOCALHOST, vec![]),
        (Ipv4Addr::LOCALHOST, vec!["bad".into(); 9]),
    ] {
        assert!(start(Request { bind, players }).is_err());
    }
}

// One client connects through an in-process UDP forwarder. Discard every fifth
// client datagram and every seventh relay datagram once both clients have joined.
async fn lossy_link(relay: SocketAddr, dropped: Arc<AtomicUsize>) -> SocketAddr {
    let socket = UdpSocket::bind((Ipv4Addr::LOCALHOST, 0)).await.unwrap();
    let addr = socket.local_addr().unwrap();
    tokio::spawn(async move {
        let mut client = None;
        let mut counts = [0usize; 2];
        let mut buf = [0u8; 65536];
        while let Ok((len, from)) = socket.recv_from(&mut buf).await {
            let dest = if from == relay {
                let Some(peer) = client else { continue };
                peer
            } else {
                client = Some(from);
                relay
            };
            let direction = usize::from(from == relay);
            counts[direction] += 1;
            if counts[direction] > 8 && counts[direction].is_multiple_of([5, 7][direction]) {
                dropped.fetch_add(1, Ordering::Relaxed);
                continue;
            }
            socket.send_to(&buf[..len], dest).await.unwrap();
        }
    });
    addr
}

#[tokio::test]
async fn recover_turns_under_loss() {
    timeout(Duration::from_secs(20), exchange()).await.unwrap()
}

async fn exchange() {
    let rng = SystemRandom::new();
    let keys = [0, 1].map(|_| Ed25519KeyPair::generate_pkcs8(&rng).unwrap());
    let players = keys
        .iter()
        .map(|k| {
            BASE64_STANDARD.encode(
                Ed25519KeyPair::from_pkcs8(k.as_ref())
                    .unwrap()
                    .public_key()
                    .as_ref(),
            )
        })
        .collect();
    let (info, endpoint) = start(Request {
        bind: Ipv4Addr::LOCALHOST,
        players,
    })
    .unwrap();
    let relay = endpoint.local_addr().unwrap();
    let dropped = Arc::new(AtomicUsize::new(0));
    let proxy = lossy_link(relay, dropped.clone()).await;
    let mut clients = vec![];
    for (i, addr) in [relay, proxy].into_iter().enumerate() {
        let mut roots = rustls::RootCertStore::empty();
        roots
            .add(BASE64_STANDARD.decode(&info.cert).unwrap().into())
            .unwrap();
        let ep = noq::Endpoint::client((Ipv4Addr::LOCALHOST, 0).into()).unwrap();
        ep.set_default_client_config(quic::client_config(roots).unwrap());
        let ep = ClientEndpoint::from_endpoint(ep);
        let token = SignedToken::decode(&BASE64_STANDARD.decode(&info.tokens[i]).unwrap()).unwrap();
        let identity = Identity::from_pkcs8(token, keys[i].as_ref()).unwrap();
        let link = ep.connect(addr, SERVER_NAME, &identity).await.unwrap();
        let (driver, channels) = LinkDriver::new(link);
        tokio::spawn(driver.run());
        clients.push(channels);
    }
    for client in &mut clients {
        let depth = client.session_start.recv().await.unwrap().unwrap();
        assert!((1..=8).contains(&depth));
    }
    let mut received = [HashSet::new(), HashSet::new()];
    for turn in 0..96u8 {
        for (i, client) in clients.iter_mut().enumerate() {
            client
                .outbound
                .send(Payload {
                    commands: vec![0x0C, turn, 2, 3, 4, 5, 6, 7].into(),
                    ..Default::default()
                })
                .await
                .unwrap();
            while let Ok(payload) = client.inbound.try_recv() {
                if payload.slot as usize != i {
                    assert!(received[i].insert(payload.commands[1]));
                }
            }
        }
        sleep(Duration::from_millis(12)).await;
    }
    for (i, client) in clients.iter_mut().enumerate() {
        while received[i].len() < 96 {
            let payload = client.inbound.recv().await.unwrap();
            if payload.slot as usize != i {
                assert!(received[i].insert(payload.commands[1]));
            }
        }
        assert_eq!(received[i], (0..96u8).collect());
    }
    assert!(dropped.load(Ordering::Relaxed) > 10);
}

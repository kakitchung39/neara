//! 用活动网卡补全直连候选。系统访问中转或公网时选择的出口可能全在 VPN 上。

use std::collections::{BTreeMap, BTreeSet};
use std::net::SocketAddr;

use airhand_proto::session::MAX_DIRECT_ADDRS;
use if_addrs::Interface;
use tracing::debug;

/// 系统枚举可能阻塞。枚举失败时照样发中转观察到的地址和路由选出的地址。
pub(super) async fn add(out: &mut Vec<SocketAddr>, local: SocketAddr, round: u32) {
    let interfaces = tokio::task::spawn_blocking(if_addrs::get_if_addrs)
        .await
        .map_err(std::io::Error::other)
        .and_then(|r| r);
    match interfaces {
        Ok(interfaces) => append(out, local, round, &interfaces),
        Err(e) => debug!(%e, "couldn't enumerate network interfaces for the direct path"),
    }
}

/// 过滤常见代理/VPN/隧道虚拟网卡名称（FlClash/Clash Meta/WireGuard/Tailscale/EasyTier 等），
/// 避免虚拟网卡地址污染直连候选或挤占物理 LAN 槽位。
pub(crate) fn is_virtual_interface_name(name: &str) -> bool {
    let lower = name.trim().to_ascii_lowercase();
    const PREFIXES: &[&str] = &[
        "utun",
        "tun",
        "tap",
        "wg",
        "meta",
        "wintun",
        "tailscale",
        "easytier",
        "clash",
        "mihomo",
        "flclash",
        "zerotier",
        "awdl",
        "llw",
        "anpi",
        "bridge",
        "docker",
        "veth",
    ];
    PREFIXES
        .iter()
        .any(|p| lower.starts_with(p) || lower.contains("wintun") || lower.contains("tailscale") || lower.contains("easytier") || lower.contains("clash") || lower.contains("meta"))
}

fn append(out: &mut Vec<SocketAddr>, local: SocketAddr, round: u32, interfaces: &[Interface]) {
    let mut by_interface: BTreeMap<_, BTreeSet<SocketAddr>> = BTreeMap::new();
    for iface in interfaces.iter().filter(|i| i.is_oper_up()) {
        if iface.is_p2p() || is_virtual_interface_name(&iface.name) {
            continue;
        }
        let ip = iface.ip().to_canonical();
        if !super::usable_ip(ip) || (ip.is_ipv6() && local.is_ipv4()) {
            continue;
        }
        // 物理局域网私有 IPv4（RFC1918）优先级最高（tier=0），其余物理接口地址次之（tier=1）
        let tier = u8::from(!super::is_private_lan_ipv4(ip));
        by_interface
            .entry((tier, &iface.name))
            .or_default()
            .insert(SocketAddr::new(ip, local.port()));
    }

    // 剔除已有列表中被 FlClash/虚拟段污染的地址（如 198.18.0.1），同时保留公网 observed 地址
    out.retain(|addr| super::usable_ip(addr.ip()));

    let mut lan_priority = Vec::new();
    let mut extra = Vec::new();
    for ((tier, _), addrs) in by_interface {
        for (ordinal, addr) in addrs.into_iter().enumerate() {
            if tier == 0 {
                lan_priority.push((ordinal, addr));
            } else {
                extra.push((ordinal, addr));
            }
        }
    }
    lan_priority.sort_unstable();
    extra.sort_unstable();

    // 同网段物理 LAN IPv4 置顶优先，确保局域网第一时间走物理网卡 QUIC 直连，随后保留公网与其余候选
    let mut merged = Vec::with_capacity(MAX_DIRECT_ADDRS);
    let mut seen = BTreeSet::new();
    for (_, addr) in lan_priority {
        if seen.insert(addr) && merged.len() < MAX_DIRECT_ADDRS {
            merged.push(addr);
        }
    }
    for addr in out.iter().copied() {
        if seen.insert(addr) && merged.len() < MAX_DIRECT_ADDRS {
            merged.push(addr);
        }
    }
    extra.retain(|(_, addr)| seen.insert(*addr));
    let room = MAX_DIRECT_ADDRS.saturating_sub(merged.len());
    if extra.len() > room && room > 0 {
        let skip = u64::from(round.saturating_sub(1)) * room as u64 % extra.len() as u64;
        extra.rotate_left(skip as usize);
    }
    merged.extend(extra.into_iter().take(room).map(|(_, addr)| addr));
    *out = merged;
}

#[cfg(test)]
mod tests {
    use super::*;
    use if_addrs::{IfAddr, IfOperStatus, Ifv4Addr, Ifv6Addr};
    use std::net::{IpAddr, Ipv4Addr, Ipv6Addr};

    fn iface(name: &str, ip: &str) -> Interface {
        let addr = match ip.parse().unwrap() {
            IpAddr::V4(ip) => IfAddr::V4(Ifv4Addr {
                ip,
                netmask: Ipv4Addr::UNSPECIFIED,
                prefixlen: 0,
                broadcast: None,
            }),
            IpAddr::V6(ip) => IfAddr::V6(Ifv6Addr {
                ip,
                netmask: Ipv6Addr::UNSPECIFIED,
                prefixlen: 0,
                broadcast: None,
            }),
        };
        Interface {
            name: name.to_owned(),
            addr,
            index: None,
            oper_status: IfOperStatus::Up,
            is_p2p: false,
            #[cfg(windows)]
            adapter_name: name.to_owned(),
        }
    }

    #[test]
    fn a_vpn_default_route_still_offers_the_other_lan_interfaces() {
        let observed = "203.0.113.10:43000".parse().unwrap();
        let clash_fake = "198.18.0.1:5000".parse().unwrap();
        let mut out = vec![observed, clash_fake];
        let mut tunnel = iface("utun4", "198.18.0.1");
        tunnel.is_p2p = true;
        let interfaces = [
            tunnel,
            iface("Meta", "198.18.0.2"),
            iface("wintun0", "100.64.0.9"),
            iface("easytier0", "10.126.246.172"),
            iface("en0", "192.168.50.4"),
            iface("en0", "::ffff:192.168.50.4"),
            iface("wifi", "fd00::4"),
            iface("wan", "203.0.113.10"),
        ];
        append(&mut out, "[::]:5000".parse().unwrap(), 1, &interfaces);
        // 物理 LAN IPv4 必须置顶优先，FlClash/虚拟网卡地址必须全部剔除
        assert_eq!(out[0], "192.168.50.4:5000".parse().unwrap());
        assert_eq!(out[1], observed);
        assert!(!out.contains(&clash_fake));
        assert!(!out.contains(&"198.18.0.2:5000".parse().unwrap()));
        assert!(!out.contains(&"100.64.0.9:5000".parse().unwrap()));
        assert!(!out.contains(&"10.126.246.172:5000".parse().unwrap()));
        for a in ["192.168.50.4:5000", "[fd00::4]:5000", "203.0.113.10:5000"] {
            assert!(out.contains(&a.parse().unwrap()));
        }
    }

    #[test]
    fn filters_inactive_interfaces_and_unusable_addresses_for_the_socket() {
        let mut down = iface("offline", "192.168.1.4");
        down.oper_status = IfOperStatus::Down;
        let mut interfaces = vec![down];
        for ip in [
            "0.0.0.0",
            "127.0.0.1",
            "169.254.1.2",
            "198.18.0.1",
            "198.19.255.254",
            "100.64.0.1",
            "224.0.0.1",
            "255.255.255.255",
            "::",
            "::1",
            "ff02::1",
            "fe80::1",
            "192.168.31.145",
            "fd00::2",
        ] {
            interfaces.push(iface("en0", ip));
        }
        let mut out = Vec::new();
        append(&mut out, "0.0.0.0:5000".parse().unwrap(), 1, &interfaces);
        let lan = "192.168.31.145:5000".parse().unwrap();
        assert_eq!(out, [lan]);
        out.clear();
        append(&mut out, "[::]:5000".parse().unwrap(), 1, &interfaces);
        assert_eq!(out, [lan, "[fd00::2]:5000".parse().unwrap()]);
    }

    #[test]
    fn retries_rotate_overflow_without_filling_the_first_offer_with_aliases() {
        let mut interfaces: Vec<_> = (1..=12)
            .map(|n| iface("wan_alias", &format!("203.0.114.{n}")))
            .collect();
        let lan = "192.168.1.4:5000".parse().unwrap();
        interfaces.push(iface("ethernet", "192.168.1.4"));
        let observed = "203.0.113.7:45000".parse().unwrap();
        let mut offered = BTreeSet::new();
        for round in 1..=3 {
            let mut out = vec![observed];
            append(&mut out, "[::]:5000".parse().unwrap(), round, &interfaces);
            assert_eq!(out.len(), MAX_DIRECT_ADDRS);
            assert_eq!(out[0], lan);
            assert_eq!(out[1], observed);
            offered.extend(out);
            interfaces.reverse();
        }
        assert!(offered.len() >= MAX_DIRECT_ADDRS + 4);
    }
}

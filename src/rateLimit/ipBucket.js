import { isIPv4, isIPv6 } from "node:net";

// Pure. The 8 groups of an IPv6 address as numbers; `::` is expanded and a dotted IPv4 tail becomes two groups.
function ipv6Groups(ip) {
    let text = ip.split("%")[0].toLowerCase(); // a zone id (fe80::1%eth0) is not part of the address
    const lastColon = text.lastIndexOf(":");
    const tail = text.slice(lastColon + 1);
    if (isIPv4(tail)) {
        const [a, b, c, d] = tail.split(".").map(Number);
        text = `${text.slice(0, lastColon + 1)}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
    }
    const [head, rest] = text.split("::");
    const headGroups = head ? head.split(":") : [];
    if (rest === undefined) return headGroups.map((group) => parseInt(group, 16));
    const restGroups = rest ? rest.split(":") : [];
    const zeros = new Array(8 - headGroups.length - restGroups.length).fill("0");
    return [...headGroups, ...zeros, ...restGroups].map((group) => parseInt(group, 16));
}

// Name used to count a client: IPv4 as is, IPv4-mapped IPv6 (::ffff:1.2.3.4) as that IPv4, any other IPv6 grouped by its
// /64 prefix (one network holds 2^64 addresses, so counting each address would make the limit useless).
// Anything that is not an IP is returned unchanged.
export function ipBucket(ip) {
    if (typeof ip !== "string") return ip;
    if (isIPv4(ip)) return ip;
    if (!isIPv6(ip)) return ip;
    const groups = ipv6Groups(ip);
    const isMapped = groups.slice(0, 5).every((group) => group === 0) && groups[5] === 0xffff;
    if (isMapped) return `${groups[6] >> 8}.${groups[6] & 255}.${groups[7] >> 8}.${groups[7] & 255}`;
    return `${groups.slice(0, 4).map((group) => group.toString(16)).join(":")}::/64`;
}

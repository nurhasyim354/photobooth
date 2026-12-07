import dgram from "node:dgram";

const serviceName = "_photobooth-print._tcp.local";

export type DiscoveredStation = { name: string; baseUrl: string };

export function discoverPrintStations(timeoutMs = 1200): Promise<DiscoveredStation[]> {
  return new Promise((resolve) => {
    const found = new Map<string, DiscoveredStation>();
    let settled = false;
    const finish = (socket?: dgram.Socket) => {
      if (settled) return;
      settled = true;
      try {
        socket?.close();
      } catch {
        /* soket sudah tertutup */
      }
      resolve([...found.values()]);
    };

    let socket: dgram.Socket;
    try {
      socket = dgram.createSocket({ type: "udp4", reuseAddr: true });
    } catch {
      resolve([]);
      return;
    }

    const timer = setTimeout(() => finish(socket), timeoutMs);
    socket.on("error", () => {
      clearTimeout(timer);
      finish(socket);
    });
    socket.on("message", (message) => {
      for (const station of parsePrintStations(message)) found.set(station.baseUrl, station);
    });
    socket.bind(0, "0.0.0.0", () => {
      try {
        socket.setMulticastTTL(255);
        socket.send(queryPacket(), 5353, "224.0.0.251");
      } catch {
        clearTimeout(timer);
        finish(socket);
      }
    });
  });
}

export function parsePrintStations(packet: Buffer): DiscoveredStation[] {
  if (packet.length < 12) return [];
  const questionCount = packet.readUInt16BE(4);
  const recordCount = packet.readUInt16BE(6) + packet.readUInt16BE(8) + packet.readUInt16BE(10);
  let offset = 12;
  for (let index = 0; index < questionCount; index += 1) {
    const skipped = skipName(packet, offset);
    if (skipped < 0 || skipped + 4 > packet.length) return [];
    offset = skipped + 4;
  }

  const ptrs: string[] = [];
  const ports = new Map<string, { port: number; target: string }>();
  const addresses = new Map<string, string[]>();

  for (let index = 0; index < recordCount; index += 1) {
    const name = readName(packet, offset);
    if (!name || name.next + 10 > packet.length) break;
    offset = name.next;
    const type = packet.readUInt16BE(offset);
    const length = packet.readUInt16BE(offset + 8);
    const dataStart = offset + 10;
    const dataEnd = dataStart + length;
    if (dataEnd > packet.length) break;
    if (type === 12) {
      const target = readName(packet, dataStart);
      if (target && name.value === serviceName) ptrs.push(target.value);
    } else if (type === 33 && length >= 6) {
      const port = packet.readUInt16BE(dataStart + 4);
      const target = readName(packet, dataStart + 6);
      if (target) ports.set(name.value, { port, target: target.value });
    } else if (type === 1 && length === 4) {
      const address = [packet[dataStart], packet[dataStart + 1], packet[dataStart + 2], packet[dataStart + 3]].join(".");
      const list = addresses.get(name.value) ?? [];
      list.push(address);
      addresses.set(name.value, list);
    }
    offset = dataEnd;
  }

  const stations: DiscoveredStation[] = [];
  for (const instance of ptrs) {
    const srv = ports.get(instance);
    if (!srv) continue;
    const address = addresses.get(srv.target)?.[0] ?? addresses.get(instance)?.[0];
    if (!address) continue;
    const label = instance.split(".")[0] || "Print Station";
    stations.push({ name: label, baseUrl: `http://${address}:${srv.port}` });
  }
  return stations;
}

function queryPacket(): Buffer {
  const header = Buffer.alloc(12);
  header.writeUInt16BE(1, 4);
  const question = Buffer.concat([encodeName(serviceName), Buffer.from([0x00, 0x0c, 0x80, 0x01])]);
  return Buffer.concat([header, question]);
}

function encodeName(name: string): Buffer {
  const labels = name.split(".").filter(Boolean).map((label) => Buffer.concat([Buffer.from([Buffer.byteLength(label)]), Buffer.from(label)]));
  return Buffer.concat([...labels, Buffer.from([0])]);
}

function readName(buffer: Buffer, start: number): { value: string; next: number } | null {
  const labels: string[] = [];
  let offset = start;
  let next = start;
  let jumped = false;
  for (let guard = 0; guard < 64; guard += 1) {
    if (offset >= buffer.length) return null;
    const length = buffer[offset];
    if (length === 0) {
      if (!jumped) next = offset + 1;
      return { value: labels.join("."), next };
    }
    if ((length & 0xc0) === 0xc0) {
      if (offset + 1 >= buffer.length) return null;
      if (!jumped) next = offset + 2;
      jumped = true;
      offset = ((length & 0x3f) << 8) | buffer[offset + 1];
      continue;
    }
    if (offset + 1 + length > buffer.length) return null;
    labels.push(buffer.subarray(offset + 1, offset + 1 + length).toString("utf8"));
    offset += 1 + length;
    if (!jumped) next = offset;
  }
  return null;
}

function skipName(buffer: Buffer, start: number): number {
  return readName(buffer, start)?.next ?? -1;
}

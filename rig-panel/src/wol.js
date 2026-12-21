import dgram from 'node:dgram';

const MAC_REGEX = /^([0-9a-fA-F]{2}[:-]){5}[0-9a-fA-F]{2}$/;

/**
 * Parses a MAC address (AA:BB:CC:DD:EE:FF or AA-BB-CC-DD-EE-FF) into a 6-byte Buffer.
 */
export function parseMac(mac) {
  if (typeof mac !== 'string' || !MAC_REGEX.test(mac.trim())) {
    throw new Error(`Geçersiz MAC adresi: "${mac}" (Örnek: AA:BB:CC:DD:EE:FF)`);
  }
  const hex = mac.trim().replace(/[:-]/g, '');
  return Buffer.from(hex, 'hex');
}

/**
 * Builds a standard 102-byte Wake-on-LAN magic packet (6x 0xFF + 16x MAC).
 */
export function buildMagicPacket(mac) {
  const macBytes = parseMac(mac);
  const packet = Buffer.alloc(102);
  packet.fill(0xff, 0, 6);
  for (let i = 0; i < 16; i++) {
    macBytes.copy(packet, 6 + i * 6);
  }
  return packet;
}

/**
 * Sends a Wake-on-LAN magic packet over UDP broadcast.
 */
export function sendWakeOnLan({ mac, broadcast = '255.255.255.255', port = 9 } = {}) {
  const packet = buildMagicPacket(mac);
  return new Promise((resolve, reject) => {
    const socket = dgram.createSocket('udp4');
    socket.once('error', (err) => {
      socket.close();
      reject(err);
    });
    socket.bind(() => {
      try {
        socket.setBroadcast(true);
        socket.send(packet, 0, packet.length, port, broadcast, (err) => {
          socket.close();
          if (err) return reject(err);
          resolve({ sent: true, mac, broadcast, port, bytes: packet.length });
        });
      } catch (err) {
        socket.close();
        reject(err);
      }
    });
  });
}

import { BlockList, isIP } from 'node:net';
import { itemAt } from '../../../common/validation/present';

type Env = Record<string, string | undefined>;

export type BookingInboundConfig = {
  auth: 'hmac' | 'api-key';
  secrets: string[];
  allowedCidrs: string[];
  mapper: 'v1';
};

const MAX_SECRETS = 2;

function list(raw: string | undefined): string[] {
  return (raw ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

export function addCidr(blockList: BlockList, cidr: string): boolean {
  const m = /^([^/]+)\/(\d{1,3})$/.exec(cidr);
  if (!m) return false;
  const address = itemAt(m, 1);
  const family = isIP(address);
  const prefix = Number(m[2]);
  if (family === 0 || prefix > (family === 4 ? 32 : 128)) return false;
  try {
    blockList.addSubnet(address, prefix, family === 4 ? 'ipv4' : 'ipv6');
    return true;
  } catch {
    return false;
  }
}

export function readBookingInboundConfig(env: Env): BookingInboundConfig {
  const authRaw = (env.BOOKING_INBOUND_AUTH ?? '').trim().toLowerCase() || 'hmac';
  if (authRaw !== 'hmac' && authRaw !== 'api-key') {
    throw new Error(`env BOOKING_INBOUND_AUTH='${authRaw}' is invalid, only hmac or api-key is accepted`);
  }
  const mapperRaw = (env.BOOKING_INBOUND_MAPPER ?? '').trim().toLowerCase() || 'v1';
  if (mapperRaw !== 'v1') {
    throw new Error(`env BOOKING_INBOUND_MAPPER='${mapperRaw}' is invalid, only v1 is accepted for now`);
  }
  const secrets = list(env.BOOKING_INBOUND_SECRETS);
  if (secrets.length > MAX_SECRETS) {
    throw new Error(`env BOOKING_INBOUND_SECRETS has ${secrets.length} values but allows at most ${MAX_SECRETS}: the current secret and the old one during rotation`);
  }
  const allowedCidrs = list(env.BOOKING_INBOUND_ALLOWED_CIDRS);
  const probe = new BlockList();
  for (const cidr of allowedCidrs) {
    if (!addCidr(probe, cidr)) {
      throw new Error(`env BOOKING_INBOUND_ALLOWED_CIDRS contains '${cidr.slice(0, 80)}', which is not a CIDR such as 10.0.0.0/8`);
    }
  }
  return { auth: authRaw, secrets, allowedCidrs, mapper: 'v1' };
}

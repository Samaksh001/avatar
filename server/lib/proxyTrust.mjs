export function isTrustedProxyEnabled(value = process.env.AVATAR_TRUST_PROXY) {
  return String(value || '').trim().toLowerCase() === 'true';
}

export function expressTrustProxySetting(value = process.env.AVATAR_TRUST_PROXY) {
  // Only the proxy on this same computer is believed. Trusting every address would let a stranger invent his own address on each try.
  return isTrustedProxyEnabled(value) ? 'loopback' : false;
}

export function clientIpFromRequest(req = {}) {
  const expressed = typeof req.ip === 'string' ? req.ip.trim() : '';
  if (expressed) return expressed;
  const socketIp = typeof req.socket?.remoteAddress === 'string' ? req.socket.remoteAddress.trim() : '';
  return socketIp || 'unknown';
}

/**
 * IPv4-only preload for Node (tsx / next / node).
 *
 * This machine's resolver synthesises NAT64 AAAA records (64:ff9b::/96) but the
 * IPv6 egress path is dead: every connect to a v6 address hangs until the OS
 * timeout, which stalls undici fetch, tsx scripts, and next dev.
 * curl survives because it falls back fast; Node's happy-eyeballs does not.
 *
 * Force lookup results to IPv4 by patching dns.lookup before net.js captures it:
 *   NODE_OPTIONS="--require <this file>" pnpm <script>
 */
"use strict";

const dns = require("node:dns");

const origLookup = dns.lookup;

dns.lookup = function patchedLookup(hostname, options, callback) {
  if (typeof options === "function") {
    callback = options;
    options = {};
  } else if (typeof options === "number") {
    options = { family: options };
  } else if (!options) {
    options = {};
  }

  return origLookup.call(dns, hostname, options, (err, address, family) => {
    if (err) return callback(err, address, family);
    if (options.all && Array.isArray(address)) {
      const v4 = address.filter((a) => a.family === 4);
      if (v4.length > 0) return callback(null, v4);
    }
    callback(err, address, family);
  });
};

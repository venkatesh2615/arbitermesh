/**
 * Web Crypto ECDSA P-256 + SHA-256 hash-chained AI Commons Provenance Receipts.
 * Uses only `globalThis.crypto.subtle` so verification runs identically in modern
 * browsers, Node.js 22+, and Cloudflare Workers.
 */

const GENESIS_HASH = "0".repeat(64);

function getCrypto() {
  const c = globalThis.crypto;
  if (!c || !c.subtle) {
    throw new Error("Web Crypto API (crypto.subtle) is unavailable in this environment.");
  }
  return c;
}

/**
 * Recursively sort object keys to guarantee canonical, byte-deterministic JSON.
 *
 * :param value: Arbitrary JSON-compatible value.
 * :return: Canonicalized JSON string.
 */
export function canonicalJson(value) {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(",")}]`;
  }
  const keys = Object.keys(value).sort();
  const entries = keys
    .filter((k) => value[k] !== undefined)
    .map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`);
  return `{${entries.join(",")}}`;
}

/**
 * Compute lowercase hex SHA-256 digest for text or structured data.
 *
 * :param input: String or JSON-serializable object.
 * :return: 64-char hex digest.
 */
export async function sha256Hex(input) {
  const text = typeof input === "string" ? input : canonicalJson(input);
  const bytes = new TextEncoder().encode(text);
  const digest = await getCrypto().subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

function toBase64(bytes) {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function fromBase64(b64) {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

/**
 * Generate an ECDSA P-256 signing keypair and export its public JWK.
 *
 * :return: `{ privateKey, publicKey, publicKeyJwk }`.
 */
export async function generateSigningIdentity() {
  const subtle = getCrypto().subtle;
  const keyPair = await subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"]
  );
  const publicKeyJwk = await subtle.exportKey("jwk", keyPair.publicKey);
  return { ...keyPair, publicKeyJwk };
}

/**
 * Issue a signed, hash-chained AI Commons Provenance & Attribution Receipt.
 *
 * :param params: `{ receiptId, mandateSummary, settlement, sources, consentLog, previousHash, signingIdentity }`.
 * :return: Signed provenance receipt JSON object.
 */
export async function createProvenanceReceipt({
  receiptId,
  mandateSummary,
  settlement,
  sources = [],
  consentLog = [],
  previousHash = GENESIS_HASH,
  signingIdentity,
}) {
  const identity = signingIdentity || (await generateSigningIdentity());
  const issuedAt = new Date().toISOString();
  const id = receiptId || `rcpt_${(await sha256Hex(`${issuedAt}:${Math.random()}`)).slice(0, 12)}`;

  const corePayload = {
    schema: "ai-commons-provenance/v1",
    receiptId: id,
    issuedAt,
    previousHash: previousHash || GENESIS_HASH,
    mandateSummary,
    settlement,
    sources,
    consentLog,
  };

  const payloadDigest = await sha256Hex(corePayload);
  const sigBuffer = await getCrypto().subtle.sign(
    { name: "ECDSA", hash: { name: "SHA-256" } },
    identity.privateKey,
    new TextEncoder().encode(payloadDigest)
  );

  return {
    ...corePayload,
    payloadDigest,
    algorithm: "ECDSA-P256-SHA256",
    signatureB64: toBase64(new Uint8Array(sigBuffer)),
    publicKeyJwk: identity.publicKeyJwk,
  };
}

/**
 * Fail-closed verification of a signed Provenance Receipt. Detects any 1-byte tamper
 * across settlement amounts, origins, attribution terms, or chain linkage.
 *
 * :param receipt: Signed receipt object.
 * :param expectedPreviousHash: Optional expected parent hash in the receipt chain.
 * :return: `{ valid, reason, recomputedDigest }`.
 */
export async function verifyProvenanceReceipt(receipt, expectedPreviousHash = null) {
  if (!receipt || typeof receipt !== "object") {
    return { valid: false, reason: "Receipt payload is missing or malformed.", recomputedDigest: null };
  }
  if (receipt.schema !== "ai-commons-provenance/v1") {
    return { valid: false, reason: `Unsupported receipt schema "${receipt.schema}".`, recomputedDigest: null };
  }
  if (expectedPreviousHash && receipt.previousHash !== expectedPreviousHash) {
    return { valid: false, reason: "Previous hash chain mismatch.", recomputedDigest: null };
  }

  const corePayload = {
    schema: receipt.schema,
    receiptId: receipt.receiptId,
    issuedAt: receipt.issuedAt,
    previousHash: receipt.previousHash,
    mandateSummary: receipt.mandateSummary,
    settlement: receipt.settlement,
    sources: receipt.sources,
    consentLog: receipt.consentLog,
  };

  const recomputedDigest = await sha256Hex(corePayload);
  if (recomputedDigest !== receipt.payloadDigest) {
    return {
      valid: false,
      reason: "SHA-256 payload digest mismatch (data tampered after signing).",
      recomputedDigest,
    };
  }

  try {
    const subtle = getCrypto().subtle;
    const pubKey = await subtle.importKey(
      "jwk",
      receipt.publicKeyJwk,
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["verify"]
    );
    const sigBytes = fromBase64(receipt.signatureB64);
    const verified = await subtle.verify(
      { name: "ECDSA", hash: { name: "SHA-256" } },
      pubKey,
      sigBytes,
      new TextEncoder().encode(receipt.payloadDigest)
    );
    if (!verified) {
      return { valid: false, reason: "ECDSA P-256 signature verification failed.", recomputedDigest };
    }
    return { valid: true, reason: "Verified ECDSA P-256 signature and SHA-256 digest.", recomputedDigest };
  } catch (err) {
    return { valid: false, reason: `Signature check error: ${err.message}`, recomputedDigest };
  }
}

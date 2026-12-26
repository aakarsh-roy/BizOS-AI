/** Working code for checking that an event really came from us. Matches backend/app/services/events.py. */
export const SIGNATURE_SAMPLES = {
  node: `import { createHmac, timingSafeEqual } from "node:crypto";

// body: the request body exactly as received, before JSON.parse
// header: the value of X-Webhook-Signature
export function isGenuine(body, header, secret) {
  const parts = Object.fromEntries((header ?? "").split(",").map((part) => part.split("=")));
  const { t, v1 } = parts;
  if (!t || !v1 || Math.abs(Date.now() / 1000 - Number(t)) > 300) return false;
  const expected = createHmac("sha256", secret).update(\`\${t}.\`).update(body).digest("hex");
  return v1.length === expected.length && timingSafeEqual(Buffer.from(v1), Buffer.from(expected));
}`,
  python: `import hashlib
import hmac
import time

# body: the request body as bytes, exactly as received
# header: the value of X-Webhook-Signature
def is_genuine(body: bytes, header: str, secret: str) -> bool:
    parts = dict(p.split("=", 1) for p in header.split(",") if "=" in p)
    t, v1 = parts.get("t", ""), parts.get("v1", "")
    if not t.isdigit() or abs(time.time() - int(t)) > 300:
        return False
    expected = hmac.new(secret.encode(), t.encode() + b"." + body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(v1, expected)`,
  php: `<?php
// $body = file_get_contents('php://input');
// $header = $_SERVER['HTTP_X_WEBHOOK_SIGNATURE'] ?? '';
function is_genuine(string $body, string $header, string $secret): bool {
    parse_str(str_replace(',', '&', $header), $parts);
    $t = $parts['t'] ?? '';
    if (!ctype_digit($t) || abs(time() - (int) $t) > 300) return false;
    $expected = hash_hmac('sha256', $t . '.' . $body, $secret);
    return hash_equals($expected, $parts['v1'] ?? '');
}`,
};

export type SampleLanguage = keyof typeof SIGNATURE_SAMPLES;

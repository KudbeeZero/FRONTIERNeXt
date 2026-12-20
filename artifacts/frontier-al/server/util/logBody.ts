/** A response body as one short log line, without anything that grants access. */
const SECRET_KEY = /token|mnemonic|secret|password|signature|adminSigned/i;
const LIMIT = 300;

export function summarizeBody(body: unknown): string {
  const text = JSON.stringify(body, (key, value) => (SECRET_KEY.test(key) && value ? "[redacted]" : value)) ?? "";
  return text.length > LIMIT ? `${text.slice(0, LIMIT)}… (${text.length} chars)` : text;
}

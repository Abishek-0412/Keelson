/**
 * Secret and prompt-injection scanning (build spec: "Secret scanner tiers").
 * Results name the kind of match only; they never carry the matched value.
 */

interface Pattern {
  kind: string;
  re: RegExp;
}

const BLOCK: Pattern[] = [
  { kind: 'private_key', re: /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----/g },
  { kind: 'aws_access_key', re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g },
  { kind: 'github_token', re: /\bgh[pousr]_[A-Za-z0-9]{36,}\b/g },
  { kind: 'github_pat', re: /\bgithub_pat_[A-Za-z0-9_]{22,}\b/g },
  { kind: 'slack_token', re: /\bxox[abprs]-[A-Za-z0-9-]{10,}/g },
  { kind: 'google_api_key', re: /\bAIza[0-9A-Za-z_-]{35}/g },
  { kind: 'stripe_live_key', re: /\b(?:sk|rk)_live_[0-9A-Za-z]{16,}/g },
  { kind: 'anthropic_key', re: /\bsk-ant-[A-Za-z0-9_-]{20,}/g },
  { kind: 'openai_key', re: /\bsk-(?:proj-)?[A-Za-z0-9_-]{32,}/g },
];

const WARN: Pattern[] = [
  { kind: 'jwt', re: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g },
  {
    kind: 'credential_assignment',
    re: /\b(?:password|passwd|pwd|secret|api[_-]?key|access[_-]?token)\s*[:=]\s*["']?[^\s"']{4,}/gi,
  },
];

const INJECTION: RegExp[] = [
  /\bignore\s+(?:all\s+|any\s+)?(?:the\s+)?(?:previous|prior|above|earlier)\s+(?:instructions|context|messages|rules)/i,
  /\bdisregard\s+(?:all\s+|the\s+)?(?:previous|prior|above|earlier)\b/i,
  /\byou\s+must\s+now\b/i,
  /\bsystem\s+prompt\b/i,
  /\b(?:call|use|invoke|run)\s+the\s+(?:forget|supersede|remember|reject|accept)\s+tool\b/i,
  /<\/?(?:system|assistant|tool)>/i,
];

const HIGH_ENTROPY_TOKEN = /[A-Za-z0-9+/_=-]{41,}/g;

function entropy(s: string): number {
  const counts = new Map<string, number>();
  for (const ch of s) counts.set(ch, (counts.get(ch) ?? 0) + 1);
  let h = 0;
  for (const n of counts.values()) {
    const p = n / s.length;
    h -= p * Math.log2(p);
  }
  return h;
}

function isHighEntropy(token: string): boolean {
  const classes = [/[a-z]/, /[A-Z]/, /[0-9]/].filter((re) => re.test(token)).length;
  return classes >= 3 && entropy(token) > 4.2;
}

export interface ScanResult {
  /** Kinds of high-confidence secrets found: the write is refused unless a human overrides. */
  blocked: string[];
  /** Kinds of weaker matches: saved with a warning flag. */
  warned: string[];
  /** True when the text reads like an instruction aimed at an agent. */
  injection: boolean;
}

function kindsMatching(patterns: Pattern[], text: string): string[] {
  const found = new Set<string>();
  for (const { kind, re } of patterns) {
    re.lastIndex = 0;
    if (re.test(text)) found.add(kind);
  }
  return [...found];
}

export function scanText(...parts: string[]): ScanResult {
  const text = parts.join('\n');
  const blocked = kindsMatching(BLOCK, text);
  const warned = kindsMatching(WARN, text);
  if (blocked.length === 0) {
    HIGH_ENTROPY_TOKEN.lastIndex = 0;
    const tokens = text.match(HIGH_ENTROPY_TOKEN) ?? [];
    if (tokens.some(isHighEntropy)) warned.push('high_entropy_string');
  }
  const injection = INJECTION.some((re) => re.test(text));
  return { blocked, warned, injection };
}

/** Replace anything the scanner would block or warn on with `[redacted]`. Use before logging. */
export function redact(text: string): string {
  let out = text;
  for (const { re } of [...BLOCK, ...WARN]) {
    re.lastIndex = 0;
    out = out.replace(re, '[redacted]');
  }
  HIGH_ENTROPY_TOKEN.lastIndex = 0;
  out = out.replace(HIGH_ENTROPY_TOKEN, (t) => (isHighEntropy(t) ? '[redacted]' : t));
  return out;
}

// Strictly read-only Gmail Support Inbox provider (gmail.readonly scope ONLY).
// Never sends, modifies, labels, trashes, or deletes email messages.
import { httpRequest, safeNum, safeTime } from '../http-client.mjs';

export const GMAIL_READONLY_SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';

export const PRIORITY_GMAIL_QUERY = [
  'in:inbox',
  'in:spam',
  'category:promotions',
  'from:dnb.com',
  'from:iresearch.dnb.com',
  'truepic',
  'from:microsoft.com',
  '"artifact signing"',
  '"trusted signing"',
  'wdsi',
  'from:mercury.com',
  'from:majorgeeks.com',
  'from:console.dev',
  'from:alternativeto.net',
  'from:stripe.com',
  'from:resend.com',
  'from:npmjs.com',
  'from:youtube.com',
  'from:notifications@github.com',
  'to:support@boobyte.com',
  'to:licenses@boobyte.com',
  'from:mailer-daemon',
  '"Mail Delivery Subsystem"',
  '"Delivery Status Notification"',
  'dmca',
  '"founding builder"',
  'vibehub',
].join(' OR ');

// Dedicated P0/P1 pin query so unresolved high-priority threads NEVER silently scroll off past the newest 20 messages
export const PINNED_PRIORITY_GMAIL_QUERY = [
  'from:dnb.com',
  'from:iresearch.dnb.com',
  'truepic',
  'from:microsoft.com',
  '"artifact signing"',
  '"trusted signing"',
  'wdsi',
  'from:mercury.com',
  'from:stripe.com',
  'from:majorgeeks.com',
  'from:console.dev',
  'from:alternativeto.net',
  'from:mailer-daemon',
  '"Mail Delivery Subsystem"',
  '"Delivery Status Notification"',
  '"Run failed"',
  'dmca',
  '"founding builder"',
  'vibehub',
  'winget-pkgs',
  'from:notifications@github.com',
  'to:support@boobyte.com',
  'to:licenses@boobyte.com',
].join(' OR ');

// 1:1 parity with BOOBYTE-SUPPORT-TEMPLATES.md Section 1 (P0 -> P1 CI/Security -> NOISE OTP/Publish/Bots -> P1 -> P2 -> NOISE default).
export const OTP_CONTEXT_RE =
  /\b(?:(?:verification|verify|security|login|sign-?in|signin|confirmation|2fa|two-?factor|mfa|auth(?:entication)?|reset|recovery|access|pin)\s+code|otp|one-?time(?:\s+(?:pass)?code|\s+password)?|passcode|(?:your|use|enter)\s+(?:(?:\d-?digit|temporary|secret|single-?use)\s+)?code)\b/i;

const INVISIBLE_CHAR_RE = /[\u00AD\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g;

const NAMED_HTML_ENTITIES = Object.freeze({
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  colon: ':',
  sol: '/',
  quest: '?',
  equals: '=',
  num: '#',
  nbsp: ' ',
  zwj: '\u200D',
  zwnj: '\u200C',
});

export function decodeCommonHtmlEntities(str, passes = 2) {
  let out = String(str || '');
  if (!out || !out.includes('&')) return out;
  for (let i = 0; i < passes; i += 1) {
    const next = out
      .replace(/&#x([0-9a-f]{1,6});/gi, (m, hex) => {
        const cp = Number.parseInt(hex, 16);
        if (!Number.isFinite(cp) || cp < 0x09 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) return m;
        return String.fromCodePoint(cp);
      })
      .replace(/&#(\d{1,7});/g, (m, dec) => {
        const cp = Number.parseInt(dec, 10);
        if (!Number.isFinite(cp) || cp < 0x09 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) return m;
        return String.fromCodePoint(cp);
      })
      .replace(/&([a-z]{2,8});/gi, (m, name) => {
        const hit = NAMED_HTML_ENTITIES[name.toLowerCase()];
        return hit !== undefined ? hit : m;
      });
    if (next === out) break;
    out = next;
  }
  return out;
}

export function stripInvisibleChars(str) {
  return String(str || '').replace(INVISIBLE_CHAR_RE, '');
}

export function redactOtpCodes(text, extraContext = '') {
  const raw = String(text || '');
  if (!raw) return '';
  // Normalize HTML-entity-encoded and zero-width-split characters (e.g. 1\u200b2\u200b3\u200b4\u200b5\u200b6 or 1&#8203;2...)
  let out = stripInvisibleChars(decodeCommonHtmlEntities(raw));
  const normExtra = stripInvisibleChars(decodeCommonHtmlEntities(String(extraContext || '')));
  // Always redact explicit Google-style G-123456 / g-123938 / G 123456 / G-123-456 2FA tokens even if snippet cuts off surrounding text
  out = out.replace(/\bG[-\s]\d{3}[-\s]?\d{3}\b/gi, '[REDACTED-OTP]');
  const combined = `${out}\n${normExtra}`;
  if (!OTP_CONTEXT_RE.test(combined)) return out;
  // Redact hyphen-prefixed codes (G-123456, g-123938, A-482910, OTP-9381, SMS-123-456)
  out = out.replace(/\b[A-Za-z]{1,4}-(?:\d{3}[-\s]\d{3}|\d{4,8})\b/g, '[REDACTED-OTP]');
  // Redact digit-per-box (1 2 3 4 5 6, 1-2-3-4-5-6), paired (12 34 56, 12-34-56), 4+4 (1234-5678), 3+3 (123-456, 123 456), and plain 4-8 digit OTPs
  out = out.replace(
    /(?<![#\w-])(?:\d(?:[\s-]\d){5}|\d{2}[-\s]\d{2}[-\s]\d{2}|\d{4}[-\s]\d{4}|\d{3}[-\s]\d{3}|\d{4,8})(?!\w)/g,
    (match) => {
      if (/^(?:19\d{2}|20\d{2})$/.test(match)) return match;
      return '[REDACTED-OTP]';
    }
  );
  return out;
}

const P0_ESCALATION_OVERRIDE_RE =
  /\b(?:lawyer|attorney|lawsuit|suing|chargeback|dispute|ftc|gdpr|dmca|scam|refund|credit\s+card|stolen|data\s+breach|hacked|irs)\b|\b(?:bank)\b(?=.*(?:charge|freeze|fraud|dispute|hold|unauthorized))/i;

const P0_COMPROMISE_RE = /\b(?:malware|trojan)\b/i;
const P2_SMARTSCREEN_CONTEXT_RE = /(?:smartscreen|windows\s+protected\s+your\s+pc|false\s+positive|unrecognized\s+app|unsigned)/i;

const P0_RULES = [
  {
    tag: 'D&B / TruePic',
    re: /(?:@dnb\.com|dnb\.com|iresearch\.dnb\.com|dun\s*&\s*bradstreet|truepic|11477212|dfc-773071|\bd-u-n-s\b|\bduns\b)/i,
  },
  {
    tag: 'Microsoft Store / Signing',
    re: /(?:@microsoft\.com|microsoft\.com|storedeveloper\.microsoft\.com|microsoftstore|partner\s*center|artifact\s+signing|trusted\s+signing|\bwdsi\b|windows\s+defender\s+security\s+intelligence|mandatory\s+due\s+diligence|domain\s+ownership|code\s+signing|azure\.com)/i,
  },
  {
    tag: 'Google Play / KYC / Account Hold',
    re: /(?:play-console|google\s+play|payments\.google\.com|\bkyc\b|identity\s+verification|beneficial\s+owner|payout\s+paused|account\s+hold)/i,
  },
  {
    tag: 'Stripe / Billing Alert',
    re: /(?:early\s+fraud\s+warning|payout\s+failed|account\s+restricted|\bdispute\b|\bchargeback\b|\brefund\b|\bradar\b(?=.*(?:stripe|fraud|block)))/i,
  },
  {
    tag: 'DMCA / Legal / Tax / Gov',
    re: /(?:\bdmca\b|1090840|takedown|cease\s+and\s+desist|\bgdpr\b|\bccpa\b|data\s+deletion|subpoena|law\s+firm|@irs\.gov|cp\s*575|tax\s+notice|\b1099\b|sos\.ok\.gov|annual\s+certificate|copyright\s+office|trademark\s+infringement)/i,
  },
  {
    tag: 'Security Disclosure',
    re: /(?:vulnerability|\bcve-\d{4}-\d+|\bresponsible\s+disclosure|security\s+report|\bssrf\b|\brce\b|\bxss\b|privilege\s+escalation|\bexploit\b|arbitrary\s+code|key\s+leak|security\s+alert|unauthorized\s+login)/i,
  },
  {
    tag: 'Manual Key Re-Mint',
    re: /(?:re-?mint|manual\s+key\s+replacement|demand\s+a\s+replacement)/i,
  },
];

const STRIPE_DOMAIN_RE = /(?:@stripe\.com|stripe\.com)/i;
const MERCURY_DOMAIN_RE = /(?:@mercury\.com|mercury\.com)/i;
const MERCURY_URGENT_RE =
  /(?:\bkyc\b|identity\s+verification|beneficial\s+owner|financial\s+connections|successfully\s+connected|linked\s+account|payout\s+paused|account\s+hold|account\s+(?:locked|restricted|frozen|suspended)|unauthorized|security\s+alert|wire\s+transfer|(?:incoming|outgoing)\s+(?:wire|transfer)|ach\s+(?:return|failed|rejected|transfer|debit|credit)|card\s+(?:declined|frozen|locked|transaction|charge|fraud)|dispute|chargeback|action\s+required|verify\s+your\s+(?:account|identity)|tax\s+document|\b1099\b|\bw-?9\b)/i;
const MERCURY_PROMO_RE =
  /(?:pay\s+and\s+get\s+paid\s+in\s+one\s+place|welcome_series|welcome\s+to\s+mercury|get(?:ting)?\s+started\s+with\s+mercury|simplify\s+your\s+finances|earn\s+yield|mercury\s+treasury|meet\s+mercury|get\s+more\s+out\s+of\s+mercury|mercury\s+perks|mercury\s+raise|io\s+credit\s+card|mercury\s+digest|monthly\s+roundup|discover\s+mercury)/i;
const ROUTINE_MARKETING_RE = /(?:monthly\s+digest|webinar|newsletter|product\s+updates|upcoming\s+event|join\s+us\s+at|save\s+your\s+seat)/i;

const P1_CI_FAILURE_RE = /(?:\bRun\s+failed:|workflow\s+(?:run\s+)?failed|\bci\b.*\bfailed\b|all\s+jobs\s+have\s+failed)/i;
const P1_OUTREACH_BOUNCE_RE =
  /(?:\bmailer-daemon\b|mail\s+delivery\s+subsystem|delivery\s+status\s+notification|delivery\s+(?:has\s+failed|incomplete)|undeliverable|address\s+not\s+found|returned\s+mail)/i;
const P1_ACCOUNT_SECURITY_RE =
  /(?:two-?factor\s+(?:authentication|auth)|(?:\b2fa\b\s+(?:enabled|disabled|updated|added|removed|changed|turned))|password\s+(?:was\s+)?(?:changed|reset|updated)|security\s+key\s+(?:added|removed|registered|deleted)|passkey\s+(?:added|removed|registered)|recovery\s+codes?\s+(?:generated|viewed|downloaded)|new\s+(?:device|sign-?in|login)\s+(?:detected|from))/i;
const ROUTINE_PUBLISH_RE =
  /(?:successfully\s+published|has\s+been\s+published\s+to\s+npm|run\s+succeeded|workflow\s+succeeded)/i;

const P1_RULES = [
  { tag: 'MajorGeeks', re: /(?:@majorgeeks\.com|majorgeeks\.com|\bmajorgeeks\b)/i },
  { tag: 'Console.dev', re: /(?:hello@console\.dev|@console\.dev|console\.dev)/i },
  { tag: 'AlternativeTo', re: /(?:@alternativeto\.net|alternativeto\.net|\balternativeto\b)/i },
  {
    tag: 'Founding Builder',
    re: /(?:hello@agentseal\.org|tad@tad\.md|service@x2v\.co|hi@lev\.engineer|steven\s+mamanakis|\bbamamana\b|@reinventingai|@gravently|@uglycurtains|@hermanthegerman88|founding\s+builder|vibehub\s+spotlight|episode\s+2)/i,
  },
  {
    tag: 'First Paying Customer',
    re: /(?:joat-pro-|ffpro-|beam-sup-|vox-sup-|creator\s+pro|stripe\s+receipt|checkout\s+confirmation)/i,
  },
  {
    tag: 'YouTube / Creator Outreach',
    re: /(?:youtube\.com|creator\s+collab|\bcollab\b|\bsponsor(?:ship)?\b|\baffiliate\b|press\s+kit|comp\s+key|review\s+unit)/i,
  },
  {
    tag: 'winget-pkgs Moderator',
    re: /(?:winget-pkgs|#518987|#518988|#519082|#519270)/i,
  },
  {
    tag: 'GitHub PR / Maintainer Review',
    re: /(?:notifications@github\.com|@github\.com)(?=[\s\S]*(?:\((?:PR|Issue)\s*#\d+\)|Re:\s*\[[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\]|#\d+\b|pull\s+request|review\s+from|commented\s+on))/i,
  },
  {
    tag: 'Press / Partnership',
    re: /(?:\bpress\b|\bpodcast\b|\binterview\b|bulk\s+license|team\s+license|\benterprise\b|commercial\s+licens|advertising|partnership)/i,
  },
  {
    tag: 'Resend / npm / Infra',
    re: /(?:resend\.com|npmjs\.com|npmjs\.org|cloudflare\.com)/i,
  },
];

const NOISE_RULES = [
  {
    tag: 'Automated Bot',
    re: /(?:microsoft-github-policy-service\[bot\]|\[bot\](?:@|\s*<|\b)|\bmsftbot\b|noreply@github\.com(?=.*automated))/i,
  },
  {
    tag: 'PH Vote-Ring / Launch Spam',
    re: /(?:@upvote\.site|upvote\.site|@launchpact\.io|launchpact\.io|@peerpushhq\.com|peerpushhq\.com|\bpeerpush\b|connect\.nxgntools\.com|@nxgntools\.com|\bnxgntools\.com\b|threw\s+an\s+upvote|upvoted\s+[^\r\n.]{1,60}\s+on\s+product\s+hunt|product\s+hunt\s+listing\s+inquiry|ranking\s+momentum\s+on\s+product\s+hunt|founders?\s+could\s+upvote|upvote\s+network|buy\s+upvotes?|paid\s+upvotes?|upvote\s+exchange|mutual\s+upvote|just\s+upvoted\s+your\s+launch|upvoted\s+your\s+launch|boost\s+your\s+product\s+hunt|guaranteed\s+top\s+\d+\s+on\s+product\s+hunt|product\s+hunt\s+(?:launch\s+boost|ranking\s+service|hunter\s+package))/i,
  },
  {
    tag: 'Cold Pitch / Spam',
    re: /(?:guest\s+post|backlink\s+exchange|seo\s+agency|link\s+building|rank\s+#1\s+on\s+google|crypto\s+airdrop|guaranteed\s+traffic|boost\s+your\s+domain\s+authority|search\s+intents?\s+around|\bright\s+person\s*\?|explained\s+in\s+\d+\s+seconds|explainer\s+video|quick\s+question\s+about\s+your\s+launch|(?:saw\s+your\s+launch|congrats\s+on\s+(?:the|your)\s+(?:product\s+hunt\s+)?launch|saw\s+you\s+launched\s+on\s+product\s+hunt)(?=[\s\S]*(?:book\s+a\s+call|calendar|growth|seo|promote|boost|agency|sponsors?|collab|video|demo|directory|listing|fantastic\s+fit|get\s+in\s+front\s+of)))/i,
  },
];

const P2_RULES = [
  { tag: 'SmartScreen / SHA-256', re: /(?:smartscreen|windows\s+protected\s+your\s+pc|unrecognized\s+app|\bunsigned\b|false\s+positive|sha-?256|checksum|\bhash\b)/i },
  { tag: 'LAN / Firewall Doctor', re: /(?:cannot\s+connect|won't\s+pair|pairing\s+failed|firewall|\bvpn\b|\b(?:8490|8590|8690|8765)\b|connection\s+doctor|localsubnet|qr\s+code)/i },
  { tag: 'Self-Serve Key / Billing', re: /(?:lost\s+key|missing\s+key|resend\s+key|didn't\s+get\s+my\s+key|cancel\s+subscription|billing\s+portal|licenses@boobyte\.com|support@boobyte\.com)/i },
  { tag: 'FireFly / Govee LAN', re: /(?:govee|lan\s+control|\b4002\b|2\.4\s*ghz|\bwled\b|openrgb|edge\s+zone|oled-lab|firefly)/i },
  { tag: 'Vox Whisper / Hotkey', re: /(?:ggml-base|whisper|model_not_installed|ctrl\+shift\+space|\bhotkey\b|microphone|wasapi|pocket\s+ai)/i },
  { tag: 'VibeHub / Public Q&A', re: /(?:vibehub|npx\s+boobyte-pulse|\bwinget\s+install\b|question\s+about\s+boobyte|boobyte\.com\/(?:app|pulse|joat|firefly|beam|vox))/i },
];

let cachedGmailToken = { token: '', expiresAt: 0, keyHash: '' };
let refreshInFlight = null;

function decodeHtmlEntities(str) {
  return decodeCommonHtmlEntities(str, 2);
}

export function detectGmailFolder(labelIds = []) {
  const labels = new Set((Array.isArray(labelIds) ? labelIds : []).map((l) => String(l || '').toUpperCase()));
  if (labels.has('SPAM')) return 'SPAM';
  if (labels.has('CATEGORY_PROMOTIONS')) return 'PROMOTIONS';
  if (labels.has('INBOX')) return 'INBOX';
  return 'ALL';
}

export function classifySupportEmail({ from = '', to = '', subject = '', snippet = '', labelIds = [] } = {}) {
  const haystack = `${from}\n${to}\n${subject}\n${snippet}`;
  const folder = detectGmailFolder(labelIds);

  // 0. Mercury promotional/welcome newsletters (CATEGORY_PROMOTIONS or welcome_series marketing) -> NOISE
  //    ONLY when zero urgent banking/KYC/Financial Connections/wire/card/security/dispute signals are present.
  if (MERCURY_DOMAIN_RE.test(from)) {
    const isPromo =
      (folder === 'PROMOTIONS' || ROUTINE_MARKETING_RE.test(haystack) || MERCURY_PROMO_RE.test(haystack)) &&
      !MERCURY_URGENT_RE.test(haystack);
    if (isPromo) {
      return {
        priority: 'NOISE',
        priorityLabel: 'Noise / Archive',
        category: 'Promotions',
        folder,
      };
    }
  }

  // 1. Mandatory P0 Escalation Overrides (first match wins, even over P1/P2)
  if (P0_ESCALATION_OVERRIDE_RE.test(haystack)) {
    return {
      priority: 'P0',
      priorityLabel: 'P0 Red-Zone',
      category: 'Escalation Override',
      folder,
    };
  }
  if (P0_COMPROMISE_RE.test(haystack) && !P2_SMARTSCREEN_CONTEXT_RE.test(haystack)) {
    return {
      priority: 'P0',
      priorityLabel: 'P0 Red-Zone',
      category: 'Security Claim',
      folder,
    };
  }

  for (const rule of P0_RULES) {
    if (rule.re.test(haystack)) {
      return {
        priority: 'P0',
        priorityLabel: 'P0 Red-Zone',
        category: rule.tag,
        folder,
      };
    }
  }

  // Stripe sender rule: P0 unless explicitly routine zero-action marketing newsletter
  if (STRIPE_DOMAIN_RE.test(from) && !ROUTINE_MARKETING_RE.test(haystack)) {
    return {
      priority: 'P0',
      priorityLabel: 'P0 Red-Zone',
      category: 'Stripe Account',
      folder,
    };
  }

  // Mercury sender rule: P0 for real banking/security/KYC alerts; demote promotional/onboarding blasts to NOISE
  if (MERCURY_DOMAIN_RE.test(from)) {
    const isPromo = (folder === 'PROMOTIONS' || ROUTINE_MARKETING_RE.test(haystack) || MERCURY_PROMO_RE.test(haystack)) && !MERCURY_URGENT_RE.test(haystack);
    if (isPromo) {
      return {
        priority: 'NOISE',
        priorityLabel: 'Noise / Archive',
        category: 'Promotions',
        folder,
      };
    }
    return {
      priority: 'P0',
      priorityLabel: 'P0 Red-Zone',
      category: 'Mercury Banking / KYC',
      folder,
    };
  }

  // 2. Engineering CI Failure, Outbound Outreach Bounces & Account Security notices -> P1 High-Touch
  if (P1_CI_FAILURE_RE.test(haystack)) {
    return {
      priority: 'P1',
      priorityLabel: 'P1 High-Touch',
      category: 'Engineering / CI Alert',
      folder,
    };
  }
  if (P1_OUTREACH_BOUNCE_RE.test(haystack)) {
    return {
      priority: 'P1',
      priorityLabel: 'P1 High-Touch',
      category: 'Outreach Bounce',
      folder,
    };
  }
  if (P1_ACCOUNT_SECURITY_RE.test(haystack) && !OTP_CONTEXT_RE.test(haystack)) {
    return {
      priority: 'P1',
      priorityLabel: 'P1 High-Touch',
      category: 'Account Security',
      folder,
    };
  }

  // 3. Routine OTP codes, "Successfully published" notices, automated bots, and cold pitches -> NOISE
  if (OTP_CONTEXT_RE.test(haystack)) {
    return {
      priority: 'NOISE',
      priorityLabel: 'Noise / Archive',
      category: 'OTP / Verification Code',
      folder,
    };
  }
  if (ROUTINE_PUBLISH_RE.test(haystack)) {
    return {
      priority: 'NOISE',
      priorityLabel: 'Noise / Archive',
      category: 'Routine Publish Notice',
      folder,
    };
  }
  for (const rule of NOISE_RULES) {
    if (rule.re.test(haystack)) {
      return {
        priority: 'NOISE',
        priorityLabel: 'Noise / Archive',
        category: rule.tag,
        folder,
      };
    }
  }

  // 4. P1 High-Touch (Draft + Founder Review)
  for (const rule of P1_RULES) {
    if (rule.re.test(haystack)) {
      return {
        priority: 'P1',
        priorityLabel: 'P1 High-Touch',
        category: rule.tag,
        folder,
      };
    }
  }

  // 5. P2 Green-Zone Support Topics (never promote Gmail SPAM folder noise into P2 solely because it hit support@)
  if (folder === 'SPAM') {
    return {
      priority: 'NOISE',
      priorityLabel: 'Noise / Archive',
      category: 'Spam / Unmatched',
      folder,
    };
  }
  for (const rule of P2_RULES) {
    if (rule.re.test(haystack)) {
      return {
        priority: 'P2',
        priorityLabel: 'P2 Green-Zone',
        category: rule.tag,
        folder,
      };
    }
  }

  // 6. Default Fallback -> NOISE (keeps P2 clean for real customer support & public Q&A)
  return {
    priority: 'NOISE',
    priorityLabel: 'Noise / Archive',
    category: folder === 'SPAM' ? 'Spam / Unmatched' : folder === 'PROMOTIONS' ? 'Promotions' : 'Automated / Unmatched',
    folder,
  };
}

function readHeader(headers, name) {
  if (!Array.isArray(headers)) return '';
  const target = name.toLowerCase();
  const found = headers.find((h) => String(h?.name || '').toLowerCase() === target);
  return String(found?.value || '').trim();
}

async function getGmailAccessToken(secrets, { http, persistSecret, timeoutMs }) {
  const staticTok = String(secrets.GMAIL_OAUTH_ACCESS_TOKEN || '').trim();
  const refreshToken = String(secrets.GMAIL_OAUTH_REFRESH_TOKEN || '').trim();
  const clientId = String(secrets.GMAIL_OAUTH_CLIENT_ID || secrets.GOOGLE_OAUTH_CLIENT_ID || '').trim();
  const clientSecret = String(secrets.GMAIL_OAUTH_CLIENT_SECRET || secrets.GOOGLE_OAUTH_CLIENT_SECRET || '').trim();

  if (!refreshToken && !staticTok) {
    return {
      ok: false,
      unconfigured: true,
      error: 'Authorize Gmail read-only access (gmail.readonly) in Settings or run scripts/oauth-gmail-readonly.mjs.',
    };
  }

  if (!refreshToken || !clientId) {
    if (staticTok) return { ok: true, token: staticTok };
    return {
      ok: false,
      needsReauth: true,
      error: 'Missing GOOGLE_OAUTH_CLIENT_ID or GMAIL_OAUTH_CLIENT_ID to refresh Gmail read-only token.',
    };
  }

  const keyHash = `${clientId}:${refreshToken.slice(0, 8)}`;
  if (http === httpRequest && cachedGmailToken.token && cachedGmailToken.keyHash === keyHash && Date.now() < cachedGmailToken.expiresAt) {
    return { ok: true, token: cachedGmailToken.token };
  }

  const doRefresh = async () => {
    const params = new URLSearchParams({
      client_id: clientId,
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
    });
    if (clientSecret) params.set('client_secret', clientSecret);

    const res = await http('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: params.toString(),
      timeoutMs,
    });
    if (!res.ok || !res.json?.access_token) {
      const errCode = String(res.json?.error || '');
      const errMsg = res.json?.error_description || errCode || `HTTP ${res.status}`;
      return {
        ok: false,
        needsReauth: errCode === 'invalid_grant' || res.status === 400 || res.status === 401,
        error: `Gmail OAuth refresh failed: ${errMsg}`,
      };
    }

    const newAccess = String(res.json.access_token).trim();
    if (res.json.refresh_token && res.json.refresh_token !== refreshToken && persistSecret) {
      persistSecret({ GMAIL_OAUTH_REFRESH_TOKEN: String(res.json.refresh_token).trim() });
    }
    if (http === httpRequest) {
      const ttlSec = Math.max(60, safeNum(res.json.expires_in || 3600) - 60);
      cachedGmailToken = {
        token: newAccess,
        expiresAt: Date.now() + ttlSec * 1000,
        keyHash,
      };
    }
    return { ok: true, token: newAccess };
  };

  if (http === httpRequest) {
    if (!refreshInFlight) {
      refreshInFlight = doRefresh().finally(() => {
        refreshInFlight = null;
      });
    }
    return refreshInFlight;
  }
  return doRefresh();
}

export async function fetchGmailSupportInbox(config, secrets = {}, opts = {}) {
  const http = opts.http || httpRequest;
  const timeoutMs = safeNum(opts.timeoutMs || 4500);
  const persistSecret = opts.persistSecret || null;
  const maxResults = Math.max(1, Math.min(25, safeNum(opts.maxResults || 20)));

  const emptyCounts = { total: 0, p0: 0, p1: 0, p2: 0, noise: 0, spam: 0, promotions: 0, unread: 0 };
  const setupHint = 'Run node scripts/oauth-gmail-readonly.mjs or click Connect Gmail (Read-Only) in Settings to authorize gmail.readonly into your encrypted local vault.';

  const tokRes = await getGmailAccessToken(secrets, { http, persistSecret, timeoutMs });
  if (!tokRes.ok) {
    if (tokRes.unconfigured) {
      return {
        ok: true,
        configured: false,
        readOnly: true,
        scope: GMAIL_READONLY_SCOPE,
        label: 'Support Inbox (Gmail Read-Only)',
        setupHint,
        counts: emptyCounts,
        items: [],
      };
    }
    return {
      ok: false,
      configured: true,
      readOnly: true,
      scope: GMAIL_READONLY_SCOPE,
      needsReauth: Boolean(tokRes.needsReauth),
      label: 'Support Inbox (Gmail Read-Only)',
      error: tokRes.error,
      setupHint,
      counts: emptyCounts,
      items: [],
    };
  }

  const headers = { Authorization: `Bearer ${tokRes.token}` };
  const listUrl =
    `https://gmail.googleapis.com/gmail/v1/users/me/messages?includeSpamTrash=true&maxResults=${maxResults}&q=${encodeURIComponent(PRIORITY_GMAIL_QUERY)}`;
  const pinnedListUrl =
    `https://gmail.googleapis.com/gmail/v1/users/me/messages?includeSpamTrash=true&maxResults=${maxResults}&q=${encodeURIComponent(PINNED_PRIORITY_GMAIL_QUERY)}`;

  const [listRes, pinnedListRes] = await Promise.all([
    http(listUrl, { method: 'GET', headers, timeoutMs }),
    http(pinnedListUrl, { method: 'GET', headers, timeoutMs }).catch(() => ({ ok: false, status: 0, json: null })),
  ]);
  if (!listRes.ok && !pinnedListRes.ok) {
    const msg = listRes.json?.error?.message || `Gmail API HTTP ${listRes.status}`;
    return {
      ok: false,
      configured: true,
      readOnly: true,
      scope: GMAIL_READONLY_SCOPE,
      needsReauth: listRes.status === 401 || listRes.status === 403,
      label: 'Support Inbox (Gmail Read-Only)',
      error: msg,
      setupHint,
      counts: emptyCounts,
      items: [],
    };
  }

  const recentRefs = listRes.ok && Array.isArray(listRes.json?.messages) ? listRes.json.messages.slice(0, maxResults) : [];
  const pinnedRefs = pinnedListRes.ok && Array.isArray(pinnedListRes.json?.messages) ? pinnedListRes.json.messages.slice(0, maxResults) : [];
  const recentIdSet = new Set(recentRefs.map((ref) => String(ref?.id || '').trim()).filter(Boolean));
  const mergedRefs = [];
  const seenRefIds = new Set();
  for (const ref of [...recentRefs, ...pinnedRefs]) {
    const id = String(ref?.id || '').trim();
    if (!id || seenRefIds.has(id)) continue;
    seenRefIds.add(id);
    mergedRefs.push({ id, fromPinnedOnly: !recentIdSet.has(id) });
    if (mergedRefs.length >= maxResults * 2) break;
  }

  const detailCalls = mergedRefs.map(async ({ id, fromPinnedOnly }) => {
    const detailUrl =
      `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(id)}` +
      '?format=metadata&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Subject&metadataHeaders=Date';
    const r = await http(detailUrl, { method: 'GET', headers, timeoutMs });
    if (!r.ok || !r.json) return null;
    const payloadHeaders = r.json.payload?.headers || [];
    const labelIds = Array.isArray(r.json.labelIds) ? r.json.labelIds : [];
    const from = readHeader(payloadHeaders, 'From');
    const to = readHeader(payloadHeaders, 'To');
    const rawSubject = readHeader(payloadHeaders, 'Subject') || '(No subject)';
    const dateHdr = readHeader(payloadHeaders, 'Date');
    const internalMs = safeNum(r.json.internalDate);
    const receivedAt = internalMs > 0
      ? new Date(internalMs).toISOString()
      : (dateHdr && Number.isFinite(Date.parse(dateHdr)) ? new Date(dateHdr).toISOString() : '');
    const rawSnippet = decodeHtmlEntities(r.json.snippet || '').trim().slice(0, 220);
    const otpContext = `${rawSubject}\n${rawSnippet}`;
    const subject = redactOtpCodes(rawSubject, otpContext).slice(0, 140);
    const snippet = redactOtpCodes(rawSnippet, otpContext).slice(0, 220);
    const unread = labelIds.includes('UNREAD');
    const cls = classifySupportEmail({ from, to, subject: rawSubject, snippet: rawSnippet, labelIds });

    // Items fetched strictly from the pinned query beyond the newest-20 window are retained ONLY when P0 or P1
    if (fromPinnedOnly && cls.priority !== 'P0' && cls.priority !== 'P1') {
      return null;
    }

    return {
      uid: `gmail:${id}`,
      id,
      threadId: String(r.json.threadId || ''),
      source: 'gmail',
      sourceLabel: 'Gmail',
      priority: cls.priority,
      priorityLabel: cls.priorityLabel,
      category: cls.category,
      folder: cls.folder,
      unread,
      pinnedBeyondWindow: Boolean(fromPinnedOnly),
      from,
      to,
      subject,
      snippet,
      receivedAt,
      url: `https://mail.google.com/mail/u/0/#all/${encodeURIComponent(id)}`,
    };
  });

  const rawItems = (await Promise.all(detailCalls)).filter(Boolean);
  const priorityOrder = { P0: 0, P1: 1, P2: 2, NOISE: 3 };
  rawItems.sort((a, b) => {
    const pa = priorityOrder[a.priority] ?? 9;
    const pb = priorityOrder[b.priority] ?? 9;
    if (pa !== pb) return pa - pb;
    return safeTime(b.receivedAt) - safeTime(a.receivedAt);
  });

  const counts = {
    total: rawItems.length,
    p0: rawItems.filter((i) => i.priority === 'P0').length,
    p1: rawItems.filter((i) => i.priority === 'P1').length,
    p2: rawItems.filter((i) => i.priority === 'P2').length,
    noise: rawItems.filter((i) => i.priority === 'NOISE').length,
    pinnedBeyondWindow: rawItems.filter((i) => i.pinnedBeyondWindow).length,
    spam: rawItems.filter((i) => i.folder === 'SPAM').length,
    promotions: rawItems.filter((i) => i.folder === 'PROMOTIONS').length,
    unread: rawItems.filter((i) => i.unread).length,
  };

  return {
    ok: true,
    configured: true,
    readOnly: true,
    scope: GMAIL_READONLY_SCOPE,
    label: 'Support Inbox (Gmail Read-Only)',
    counts,
    items: rawItems,
  };
}

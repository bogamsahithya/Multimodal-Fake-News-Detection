import dns from 'dns/promises';
import net from 'net';
import * as cheerio from 'cheerio';

export class UrlExtractionError extends Error {
  status: number;
  code: string;
  httpStatus?: number;
  mimeType?: string;

  constructor(
    message: string,
    status: number,
    code: string,
    extra?: { httpStatus?: number; mimeType?: string }
  ) {
    super(message);
    this.name = 'UrlExtractionError';
    this.status = status;
    this.code = code;
    this.httpStatus = extra?.httpStatus;
    this.mimeType = extra?.mimeType;
  }
}

export interface ExtractedPublicArticle {
  url: string;
  finalUrl: string;
  domain: string;
  protocol: string;
  pathname: string;
  title: string;
  publisher: string;
  author: string;
  publishedDate: string;
  description: string;
  body: string;
  httpStatus: number;
  mimeType: string;
  extractionMethod?: 'html_scraper' | 'mediawiki_api_fallback' | 'plain_text';
}

const MAX_URL_LENGTH = 2048;
const MAX_REDIRECTS = 5;
const FETCH_TIMEOUT_MS = 10000;
const MAX_HTML_BYTES = 2 * 1024 * 1024; // 2 MB cap
const MIN_ARTICLE_WORDS = 15;
const MIN_ARTICLE_CHARS = 60;

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  'metadata.google.internal',
  'metadata',
  '169.254.169.254',
]);

function isPrivateOrReservedIpv4(ip: string): boolean {
  const parts = ip.split('.').map((p) => Number(p));
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b, c] = parts;

  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 0 && c === 0) return true; // 192.0.0.0/24
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15
  if (a >= 224) return true; // 224.0.0.0/4 multicast & 240/4 reserved

  return false;
}

function isPrivateOrReservedIp(ipRaw: string): boolean {
  const ip = ipRaw.replace(/^\[|\]$/g, '').split('%')[0].toLowerCase();
  const version = net.isIP(ip);
  if (version === 4) {
    return isPrivateOrReservedIpv4(ip);
  }
  if (version === 6) {
    if (ip === '::' || ip === '::1') return true;
    if (ip.startsWith('fe80:') || ip.startsWith('fc') || ip.startsWith('fd')) return true;
    if (ip.startsWith('ff')) return true; // multicast
    // Check IPv4-mapped IPv6 ::ffff:a.b.c.d
    const v4Mapped = ip.match(/::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
    if (v4Mapped) {
      return isPrivateOrReservedIpv4(v4Mapped[1]);
    }
    return false;
  }
  return true;
}

export async function validatePublicUrlSafe(rawUrl: string): Promise<URL> {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) {
    throw new UrlExtractionError('Please provide a news article URL.', 400, 'EMPTY_URL');
  }
  if (trimmed.length > MAX_URL_LENGTH) {
    throw new UrlExtractionError(
      `URL exceeds the maximum length of ${MAX_URL_LENGTH} characters.`,
      400,
      'URL_TOO_LONG'
    );
  }
  if (/\s/.test(trimmed)) {
    throw new UrlExtractionError('URL cannot contain whitespace.', 400, 'INVALID_URL');
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new UrlExtractionError(
      'Malformed URL format. Provide a full http:// or https:// news article URL.',
      400,
      'INVALID_URL'
    );
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new UrlExtractionError(
      `Unsupported URL protocol "${parsed.protocol}". Only public HTTP and HTTPS URLs are permitted.`,
      400,
      'INVALID_PROTOCOL'
    );
  }

  if (parsed.username || parsed.password) {
    throw new UrlExtractionError(
      'URLs containing embedded credentials are not permitted.',
      400,
      'INVALID_URL'
    );
  }

  const host = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (
    !host ||
    BLOCKED_HOSTNAMES.has(host) ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localhost') ||
    host.endsWith('.arpa')
  ) {
    throw new UrlExtractionError(
      `Access to local or internal hostname "${host}" is blocked for security reasons.`,
      400,
      'PRIVATE_IP_BLOCKED'
    );
  }

  if (net.isIP(host)) {
    if (isPrivateOrReservedIp(host)) {
      throw new UrlExtractionError(
        `Access to private or loopback IP address "${host}" is blocked.`,
        400,
        'PRIVATE_IP_BLOCKED'
      );
    }
    return parsed;
  }

  if (!host.includes('.') || host.startsWith('.') || host.endsWith('.') || host.includes('..')) {
    throw new UrlExtractionError(
      `URL hostname "${host}" is not a valid public domain.`,
      400,
      'INVALID_URL'
    );
  }

  // DNS resolution SSRF check
  let resolved: Array<{ address: string; family: number }>;
  try {
    resolved = await dns.lookup(host, { all: true });
  } catch {
    throw new UrlExtractionError(
      `Unable to resolve domain "${host}". The website may not exist or may be unreachable.`,
      400,
      'DNS_RESOLUTION_FAILED'
    );
  }

  if (!resolved.length || resolved.some((entry) => isPrivateOrReservedIp(entry.address))) {
    throw new UrlExtractionError(
      `Domain "${host}" resolved to a private or restricted network address and was blocked.`,
      400,
      'PRIVATE_IP_BLOCKED'
    );
  }

  return parsed;
}

async function readResponseWithLimit(res: Response, maxBytes: number): Promise<Buffer> {
  if (!res.body) {
    const ab = await res.arrayBuffer();
    if (ab.byteLength > maxBytes) {
      throw new UrlExtractionError(
        'Target web page exceeded the 2 MB extraction size limit.',
        413,
        'RESPONSE_TOO_LARGE'
      );
    }
    return Buffer.from(ab);
  }

  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new UrlExtractionError(
          'Target web page exceeded the 2 MB extraction size limit.',
          413,
          'RESPONSE_TOO_LARGE'
        );
      }
      chunks.push(value);
    }
  }

  return Buffer.concat(chunks.map((c) => Buffer.from(c)));
}

function decodeHtmlBuffer(buf: Buffer, contentTypeHeader: string): string {
  const headerCharsetMatch = contentTypeHeader.match(/charset=([^;\s]+)/i);
  let charset = (headerCharsetMatch?.[1] || '').replace(/["']/g, '').toLowerCase();

  if (!charset) {
    const asciiHead = buf.subarray(0, 2048).toString('latin1');
    const metaCharset = asciiHead.match(/<meta[^>]+charset=["']?\s*([a-zA-Z0-9_-]+)/i);
    charset = (metaCharset?.[1] || 'utf-8').toLowerCase();
  }

  try {
    return new TextDecoder(charset).decode(buf);
  } catch {
    return new TextDecoder('utf-8').decode(buf);
  }
}

function parseJsonLdArticle($: cheerio.CheerioAPI): {
  title?: string;
  publisher?: string;
  author?: string;
  publishedDate?: string;
  description?: string;
  articleBody?: string;
} {
  const result: {
    title?: string;
    publisher?: string;
    author?: string;
    publishedDate?: string;
    description?: string;
    articleBody?: string;
  } = {};

  $('script[type="application/ld+json"]').each((_idx, el) => {
    const raw = $(el).text().trim();
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw) as unknown;
      const nodes: Array<Record<string, unknown>> = [];
      const collect = (item: unknown) => {
        if (!item) return;
        if (Array.isArray(item)) {
          item.forEach(collect);
        } else if (typeof item === 'object') {
          const obj = item as Record<string, unknown>;
          nodes.push(obj);
          if (Array.isArray(obj['@graph'])) {
            obj['@graph'].forEach(collect);
          }
        }
      };
      collect(parsed);

      for (const node of nodes) {
        const typeVal = String(node['@type'] || '');
        if (!/article|news|report|blogposting|webpage/i.test(typeVal)) continue;

        if (!result.title && typeof node.headline === 'string') {
          result.title = node.headline.trim();
        }
        if (!result.description && typeof node.description === 'string') {
          result.description = node.description.trim();
        }
        if (!result.publishedDate && typeof node.datePublished === 'string') {
          result.publishedDate = node.datePublished.trim();
        }
        if (!result.articleBody && typeof node.articleBody === 'string') {
          result.articleBody = node.articleBody.trim();
        }
        if (!result.publisher && node.publisher && typeof node.publisher === 'object') {
          const pubName = (node.publisher as Record<string, unknown>).name;
          if (typeof pubName === 'string' && pubName.trim()) {
            result.publisher = pubName.trim();
          }
        }
        if (!result.author && node.author) {
          if (typeof node.author === 'string') {
            result.author = node.author.trim();
          } else if (Array.isArray(node.author)) {
            const names = node.author
              .map((a) =>
                typeof a === 'string'
                  ? a
                  : a && typeof a === 'object'
                  ? String((a as Record<string, unknown>).name || '')
                  : ''
              )
              .filter(Boolean);
            if (names.length) result.author = names.join(', ');
          } else if (typeof node.author === 'object') {
            const aName = (node.author as Record<string, unknown>).name;
            if (typeof aName === 'string') result.author = aName.trim();
          }
        }
      }
    } catch {
      // Ignore malformed JSON-LD blocks
    }
  });

  return result;
}

const DESCRIPTIVE_RESEARCH_UA =
  'MultimodalMisinformationLab/2.0 (Academic Research Platform; node-fetch)';

function parseWikipediaTarget(urlObj: URL): { lang: string; pageTitle: string } | null {
  const host = urlObj.hostname.toLowerCase();
  const wikiHostMatch = host.match(/^([a-z0-9-]+)\.wikipedia\.org$/);
  if (!wikiHostMatch) return null;

  const lang = wikiHostMatch[1];
  let rawTitle = '';

  if (urlObj.pathname.startsWith('/wiki/')) {
    rawTitle = urlObj.pathname.slice('/wiki/'.length);
  } else if (urlObj.pathname === '/w/index.php' && urlObj.searchParams.get('title')) {
    rawTitle = urlObj.searchParams.get('title') || '';
  }

  let decodedTitle = '';
  try {
    decodedTitle = decodeURIComponent(rawTitle).replace(/_/g, ' ').trim();
  } catch {
    decodedTitle = rawTitle.replace(/_/g, ' ').trim();
  }

  // Validate Wikipedia page title (non-empty, <= 255 chars, no control chars)
  if (!decodedTitle || decodedTitle.length > 255 || /[\u0000-\u001F\u007F<>|{}]/.test(decodedTitle)) {
    return null;
  }

  return { lang, pageTitle: decodedTitle };
}

async function fetchViaMediaWikiApi(
  rawUrl: string,
  wikiHostUrl: URL,
  wikiTarget: { lang: string; pageTitle: string }
): Promise<ExtractedPublicArticle> {
  const apiUrl = new URL(`https://${wikiTarget.lang}.wikipedia.org/w/api.php`);
  apiUrl.searchParams.set('action', 'query');
  apiUrl.searchParams.set('prop', 'extracts|info|description|revisions');
  apiUrl.searchParams.set('inprop', 'url');
  apiUrl.searchParams.set('explaintext', '1');
  apiUrl.searchParams.set('exsectionformat', 'plain');
  apiUrl.searchParams.set('redirects', '1');
  apiUrl.searchParams.set('rvprop', 'timestamp');
  apiUrl.searchParams.set('titles', wikiTarget.pageTitle);
  apiUrl.searchParams.set('format', 'json');
  apiUrl.searchParams.set('formatversion', '2');

  await validatePublicUrlSafe(apiUrl.toString());

  let apiRes: Response;
  try {
    apiRes = await fetch(apiUrl.toString(), {
      method: 'GET',
      redirect: 'error',
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      headers: {
        Accept: 'application/json',
        'User-Agent': DESCRIPTIVE_RESEARCH_UA,
      },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn(`[urlFetcher] MediaWiki API request failed host=${apiUrl.hostname} reason=${msg}`);
    throw new UrlExtractionError(
      `Failed to retrieve Wikipedia article via MediaWiki API (${apiUrl.hostname}): ${msg}`,
      502,
      'URL_INACCESSIBLE'
    );
  }

  if (!apiRes.ok) {
    console.warn(
      `[urlFetcher] MediaWiki API non-OK response host=${apiUrl.hostname} status=${apiRes.status}`
    );
    throw new UrlExtractionError(
      `MediaWiki public API (${apiUrl.hostname}) returned HTTP ${apiRes.status}.`,
      apiRes.status === 403 || apiRes.status === 429 ? 403 : 502,
      apiRes.status === 403 || apiRes.status === 429 ? 'ACCESS_BLOCKED' : 'URL_INACCESSIBLE',
      { httpStatus: apiRes.status }
    );
  }

  const data = (await apiRes.json()) as {
    query?: {
      pages?: Array<{
        title?: string;
        missing?: boolean;
        invalid?: boolean;
        invalidreason?: string;
        extract?: string;
        description?: string;
        canonicalurl?: string;
        touched?: string;
        revisions?: Array<{ timestamp?: string }>;
      }>;
    };
  };

  const page = data.query?.pages?.[0];
  if (!page || page.invalid) {
    throw new UrlExtractionError(
      page?.invalidreason || `Invalid Wikipedia page title "${wikiTarget.pageTitle}".`,
      400,
      'INVALID_URL',
      { httpStatus: apiRes.status }
    );
  }
  if (page.missing) {
    throw new UrlExtractionError(
      `Wikipedia page "${wikiTarget.pageTitle}" does not exist on ${wikiHostUrl.hostname}.`,
      404,
      'URL_INACCESSIBLE',
      { httpStatus: 404 }
    );
  }

  const body = (page.extract || '').replace(/\n{3,}/g, '\n\n').trim();
  const wordCount = body ? body.split(/\s+/).length : 0;
  if (body.length < MIN_ARTICLE_CHARS || wordCount < MIN_ARTICLE_WORDS) {
    throw new UrlExtractionError(
      `MediaWiki API returned only ${wordCount} words (${body.length} chars) for "${page.title || wikiTarget.pageTitle}".`,
      422,
      'INSUFFICIENT_ARTICLE_TEXT',
      { httpStatus: apiRes.status, mimeType: 'application/json' }
    );
  }

  const publishedDate = (
    page.revisions?.[0]?.timestamp ||
    page.touched ||
    'Not specified'
  ).slice(0, 64);

  const firstParagraph = body.split(/\n+/).find((p) => p.trim().length > 30) || body;
  const description = (page.description || firstParagraph.slice(0, 300)).trim().slice(0, 1500);

  return {
    url: rawUrl.trim(),
    finalUrl: rawUrl.trim(),
    domain: wikiHostUrl.hostname,
    protocol: wikiHostUrl.protocol.replace(':', '').toUpperCase(),
    pathname: wikiHostUrl.pathname || '/',
    title: (page.title || wikiTarget.pageTitle).slice(0, 480),
    publisher: `Wikipedia (${wikiHostUrl.hostname})`,
    author: 'Wikipedia contributors (MediaWiki API)',
    publishedDate,
    description,
    body: body.slice(0, 18000),
    httpStatus: apiRes.status,
    mimeType: 'application/json (MediaWiki API)',
    extractionMethod: 'mediawiki_api_fallback',
  };
}

const BROWSER_DOCUMENT_HEADERS: Record<string, string> = {
  Accept:
    'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.9,te;q=0.8,hi;q=0.8,ta;q=0.7,ur;q=0.7',
  'Cache-Control': 'no-cache',
  'Sec-Ch-Ua': '"Chromium";v="131", "Not_A Brand";v="24"',
  'Sec-Ch-Ua-Mobile': '?0',
  'Sec-Ch-Ua-Platform': '"Windows"',
  'Upgrade-Insecure-Requests': '1',
  'Sec-Fetch-Dest': 'document',
  'Sec-Fetch-Mode': 'navigate',
  'Sec-Fetch-Site': 'none',
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
};

const RESEARCH_BOT_HEADERS: Record<string, string> = {
  Accept:
    'text/html,application/xhtml+xml,application/xml;q=0.9,text/plain;q=0.8,*/*;q=0.5',
  'Accept-Language':
    'en-US,en;q=0.9,te;q=0.8,hi;q=0.8,ta;q=0.7,ur;q=0.7',
  'Cache-Control': 'no-cache',
  'User-Agent': DESCRIPTIVE_RESEARCH_UA,
};

async function fetchFollowingSafeRedirects(
  startUrl: URL,
  headers: Record<string, string>
): Promise<{
  finalUrl: URL;
  response: Response | null;
  fetchError: UrlExtractionError | null;
}> {
  let currentUrl = startUrl;
  let response: Response | null = null;
  let fetchError: UrlExtractionError | null = null;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    try {
      response = await fetch(currentUrl.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        headers,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn(`[urlFetcher] Upstream connect error host=${currentUrl.hostname} reason=${msg}`);
      if (msg.toLowerCase().includes('abort') || msg.toLowerCase().includes('timeout')) {
        fetchError = new UrlExtractionError(
          `Request to "${currentUrl.hostname}" timed out after ${FETCH_TIMEOUT_MS / 1000}s.`,
          504,
          'URL_TIMEOUT'
        );
      } else {
        fetchError = new UrlExtractionError(
          `Failed to connect to "${currentUrl.hostname}": ${msg}`,
          502,
          'URL_INACCESSIBLE'
        );
      }
      break;
    }

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location) {
        fetchError = new UrlExtractionError(
          `Remote server returned HTTP ${response.status} redirect without a Location header.`,
          502,
          'URL_INACCESSIBLE',
          { httpStatus: response.status }
        );
        break;
      }
      if (hop === MAX_REDIRECTS) {
        fetchError = new UrlExtractionError(
          'Too many HTTP redirects while fetching article URL.',
          502,
          'TOO_MANY_REDIRECTS'
        );
        break;
      }
      const nextTarget = new URL(location, currentUrl).toString();
      currentUrl = await validatePublicUrlSafe(nextTarget);
      continue;
    }

    break;
  }

  return { finalUrl: currentUrl, response, fetchError };
}

export async function fetchAndExtractPublicArticle(
  rawUrl: string
): Promise<ExtractedPublicArticle> {
  const initialValidatedUrl = await validatePublicUrlSafe(rawUrl);
  const initialWikiTarget = parseWikipediaTarget(initialValidatedUrl);

  let { finalUrl: currentUrl, response, fetchError } = await fetchFollowingSafeRedirects(
    initialValidatedUrl,
    RESEARCH_BOT_HEADERS
  );

  let finalWikiTarget = parseWikipediaTarget(currentUrl) || initialWikiTarget;

  // If a non-Wikipedia public news website blocks our research User-Agent (e.g. CDN HTTP 401/403/406/429),
  // perform one clean retry with standard public browser document headers while re-enforcing all SSRF & redirect checks.
  if (
    !finalWikiTarget &&
    !fetchError &&
    response &&
    (response.status === 401 ||
      response.status === 403 ||
      response.status === 406 ||
      response.status === 429)
  ) {
    console.warn(
      `[urlFetcher] Upstream HTTP ${response.status} with research User-Agent for host=${currentUrl.hostname}; retrying once with standard document headers.`
    );
    const retryResult = await fetchFollowingSafeRedirects(
      initialValidatedUrl,
      BROWSER_DOCUMENT_HEADERS
    );
    if (!retryResult.fetchError && retryResult.response) {
      currentUrl = retryResult.finalUrl;
      response = retryResult.response;
      fetchError = retryResult.fetchError;
      finalWikiTarget = parseWikipediaTarget(currentUrl) || initialWikiTarget;
    }
  }

  if (fetchError) {
    if (finalWikiTarget) {
      console.info(
        `[urlFetcher] Falling back to MediaWiki API for "${finalWikiTarget.pageTitle}" after HTML fetch error (${fetchError.code}).`
      );
      return fetchViaMediaWikiApi(rawUrl, currentUrl, finalWikiTarget);
    }
    throw fetchError;
  }

  if (!response) {
    if (finalWikiTarget) {
      return fetchViaMediaWikiApi(rawUrl, currentUrl, finalWikiTarget);
    }
    throw new UrlExtractionError('No HTTP response received from URL.', 502, 'URL_INACCESSIBLE');
  }

  if (!response.ok) {
    console.warn(
      `[urlFetcher] Upstream HTTP error host=${currentUrl.hostname} status=${response.status}`
    );
  }

  if (response.status === 402) {
    throw new UrlExtractionError(
      `Publisher "${currentUrl.hostname}" requires payment or subscription (HTTP 402). Content cannot be extracted.`,
      402,
      'PAYWALL_DETECTED',
      { httpStatus: 402 }
    );
  }

  if (response.status === 401 || response.status === 403 || response.status === 429) {
    if (finalWikiTarget) {
      console.info(
        `[urlFetcher] Upstream Wikipedia HTML returned HTTP ${response.status}; invoking MediaWiki API fallback for "${finalWikiTarget.pageTitle}".`
      );
      return fetchViaMediaWikiApi(rawUrl, currentUrl, finalWikiTarget);
    }
    throw new UrlExtractionError(
      `Website "${currentUrl.hostname}" returned upstream HTTP ${response.status} and restricted automated retrieval. No article content was fabricated.`,
      403,
      'ACCESS_BLOCKED',
      { httpStatus: response.status }
    );
  }

  if (!response.ok) {
    if (finalWikiTarget && response.status >= 500) {
      return fetchViaMediaWikiApi(rawUrl, currentUrl, finalWikiTarget);
    }
    throw new UrlExtractionError(
      `Target website "${currentUrl.hostname}" returned upstream HTTP ${response.status} (${response.statusText || 'Error'}).`,
      502,
      'URL_INACCESSIBLE',
      { httpStatus: response.status }
    );
  }

  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  if (
    contentType &&
    !contentType.includes('text/html') &&
    !contentType.includes('application/xhtml+xml') &&
    !contentType.includes('text/plain')
  ) {
    throw new UrlExtractionError(
      `URL returned unsupported content type "${contentType}". Only HTML or plain-text news articles can be extracted.`,
      415,
      'UNSUPPORTED_PAGE_TYPE',
      { httpStatus: response.status, mimeType: contentType }
    );
  }

  const rawBuf = await readResponseWithLimit(response, MAX_HTML_BYTES);
  const decoded = decodeHtmlBuffer(rawBuf, contentType);

  if (contentType.includes('text/plain') && !decoded.trim().startsWith('<')) {
    const plainBody = decoded.replace(/\s+/g, ' ').trim();
    const wordCount = plainBody ? plainBody.split(/\s+/).length : 0;
    if (plainBody.length < MIN_ARTICLE_CHARS || wordCount < MIN_ARTICLE_WORDS) {
      throw new UrlExtractionError(
        `Plain-text page contains only ${wordCount} words (${plainBody.length} chars), below minimum threshold.`,
        422,
        'INSUFFICIENT_ARTICLE_TEXT',
        { httpStatus: response.status, mimeType: contentType }
      );
    }
    return {
      url: rawUrl.trim(),
      finalUrl: currentUrl.toString(),
      domain: currentUrl.hostname,
      protocol: currentUrl.protocol.replace(':', '').toUpperCase(),
      pathname: currentUrl.pathname || '/',
      title: `Plain Text Document — ${currentUrl.hostname}`,
      publisher: currentUrl.hostname,
      author: 'Not specified',
      publishedDate: 'Not specified',
      description: plainBody.slice(0, 240),
      body: plainBody.slice(0, 18000),
      httpStatus: response.status,
      mimeType: contentType || 'text/plain',
      extractionMethod: 'plain_text',
    };
  }

  const $ = cheerio.load(decoded);
  const jsonLd = parseJsonLdArticle($);

  const metaContent = (selectors: string[]): string => {
    for (const sel of selectors) {
      const el = $(sel).first();
      const val = (el.attr('content') || el.text() || '').replace(/\s+/g, ' ').trim();
      if (val) return val;
    }
    return '';
  };

  const title =
    metaContent([
      'meta[property="og:title"]',
      'meta[name="twitter:title"]',
      'article h1',
      'main h1',
      'h1',
    ]) ||
    jsonLd.title ||
    $('title').first().text().replace(/\s+/g, ' ').trim() ||
    `Article from ${currentUrl.hostname}`;

  const publisher =
    metaContent([
      'meta[property="og:site_name"]',
      'meta[name="application-name"]',
      'meta[name="publisher"]',
    ]) ||
    jsonLd.publisher ||
    currentUrl.hostname;

  const author =
    metaContent([
      'meta[name="author"]',
      'meta[property="article:author"]',
      'meta[name="byl"]',
      '[rel="author"]',
      '[itemprop="author"]',
    ]) ||
    jsonLd.author ||
    'Not specified in page metadata';

  const publishedDate = (
    metaContent([
      'meta[property="article:published_time"]',
      'meta[name="pubdate"]',
      'meta[name="publishdate"]',
      'meta[name="date"]',
      'meta[property="og:updated_time"]',
      'time[datetime]',
    ]) ||
    jsonLd.publishedDate ||
    'Not specified'
  ).slice(0, 64);

  const description = (
    metaContent([
      'meta[name="description"]',
      'meta[property="og:description"]',
      'meta[name="twitter:description"]',
    ]) ||
    jsonLd.description ||
    ''
  ).slice(0, 1500);

  // Extract __NEXT_DATA__ fallback text before stripping scripts if needed later
  let nextDataText = '';
  const nextDataRaw = $('script#__NEXT_DATA__').first().text().trim();
  if (nextDataRaw) {
    try {
      const nextJson = JSON.parse(nextDataRaw) as unknown;
      const collected: string[] = [];
      const walk = (node: unknown, depth: number) => {
        if (depth > 9 || collected.length >= 60 || !node) return;
        if (typeof node === 'string') {
          const clean = node.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
          if (clean.length >= 45 && clean.split(/\s+/).length >= 8 && !/^https?:\/\//i.test(clean)) {
            collected.push(clean);
          }
        } else if (Array.isArray(node)) {
          for (const item of node.slice(0, 40)) walk(item, depth + 1);
        } else if (typeof node === 'object') {
          for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
            if (/url|href|image|icon|slug|id|class|style|token|css|font/i.test(k)) continue;
            walk(v, depth + 1);
          }
        }
      };
      walk(nextJson, 0);
      nextDataText = Array.from(new Set(collected)).join('\n\n');
    } catch {
      // Ignore malformed __NEXT_DATA__
    }
  }

  // Clean non-article chrome
  $(
    'script, style, noscript, iframe, svg, nav, footer, aside, form, button, [role="navigation"], [aria-hidden="true"], .cookie-banner, .newsletter-signup, .ad-container, .advertisement'
  ).remove();

  // Score candidate containers so tiny header/related <article> cards do not shadow full articles
  const candidateSelectors = [
    '[itemprop="articleBody"]',
    'article',
    '.article-body',
    '.story-body',
    '.post-content',
    '.entry-content',
    'main',
    '[role="main"]',
    '#content',
    'body',
  ];

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const extractParagraphsFromEl = (el: cheerio.Cheerio<any>): string[] => {
    const out: string[] = [];
    const seen = new Set<string>();
    el.find('p').each((_i, node) => {
      const txt = $(node).text().replace(/\s+/g, ' ').trim();
      if (txt.length >= 25 && !seen.has(txt)) {
        seen.add(txt);
        out.push(txt);
      }
    });
    return out;
  };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let bestRoot: cheerio.Cheerio<any> = $('body').first();
  let bestParagraphs: string[] = [];
  let bestScore = -1;

  for (const sel of candidateSelectors) {
    $(sel).each((_idx, el) => {
      const candidate = $(el);
      const paras = extractParagraphsFromEl(candidate);
      const joinedLen = paras.join(' ').length;
      const bonus = sel === 'body' ? 0 : 120;
      const score = joinedLen > 0 ? joinedLen + bonus : 0;
      if (score > bestScore) {
        bestScore = score;
        bestRoot = candidate;
        bestParagraphs = paras;
      }
    });
  }

  let body = bestParagraphs.join('\n\n');
  if (
    jsonLd.articleBody &&
    jsonLd.articleBody.length >= 200 &&
    (body.length < 150 || jsonLd.articleBody.length > body.length * 1.4)
  ) {
    body = jsonLd.articleBody;
  }

  // Fallback to headings/blockquotes/list items/prose blocks if <p> extraction is sparse
  if (body.length < 180) {
    const extraBlocks: string[] = bestParagraphs.slice();
    const seen = new Set(extraBlocks);
    bestRoot.find('h1, h2, h3, blockquote, li, p').each((_i, el) => {
      const txt = $(el).text().replace(/\s+/g, ' ').trim();
      if (txt.length >= 24 && txt.split(/\s+/).length >= 4 && !seen.has(txt)) {
        seen.add(txt);
        extraBlocks.push(txt);
      }
    });
    const combinedExtra = extraBlocks.join('\n\n').trim();
    if (combinedExtra.length > body.length) {
      body = combinedExtra;
    }
  }

  if (body.length < MIN_ARTICLE_CHARS && nextDataText.length >= MIN_ARTICLE_CHARS) {
    body = nextDataText;
  }
  if (body.length < MIN_ARTICLE_CHARS) {
    body = bestRoot.text().replace(/\s+/g, ' ').trim();
  }
  if (body.length < MIN_ARTICLE_CHARS && description.length >= MIN_ARTICLE_CHARS) {
    body = `${title}\n\n${description}`;
  }

  const lowerCombined = `${title} ${body}`.toLowerCase();
  if (
    /subscribe to continue|subscriber-only|sign in to read|log in to continue|create a free account to continue|paywall/.test(
      lowerCombined
    ) &&
    body.length < 500
  ) {
    throw new UrlExtractionError(
      'Paywall or subscriber login gate detected on the target page; full article body is restricted.',
      402,
      'PAYWALL_DETECTED',
      { httpStatus: response.status, mimeType: contentType || 'text/html' }
    );
  }

  if (
    /access denied|enable javascript and cookies|cf-browser-verification|attention required! \| cloudflare|verify you are human|captcha/.test(
      lowerCombined
    ) &&
    body.length < 500
  ) {
    if (finalWikiTarget) {
      console.info(
        `[urlFetcher] Wikipedia soft-block HTML detected; using MediaWiki API fallback for "${finalWikiTarget.pageTitle}".`
      );
      return fetchViaMediaWikiApi(rawUrl, currentUrl, finalWikiTarget);
    }
    throw new UrlExtractionError(
      'Anti-bot challenge or login screen returned instead of public article text.',
      403,
      'ACCESS_BLOCKED',
      { httpStatus: response.status, mimeType: contentType || 'text/html' }
    );
  }

  const wordCount = body ? body.split(/\s+/).length : 0;
  if (body.length < MIN_ARTICLE_CHARS || wordCount < MIN_ARTICLE_WORDS) {
    if (finalWikiTarget) {
      console.info(
        `[urlFetcher] Wikipedia HTML body insufficient (${wordCount} words); using MediaWiki API fallback for "${finalWikiTarget.pageTitle}".`
      );
      return fetchViaMediaWikiApi(rawUrl, currentUrl, finalWikiTarget);
    }
    throw new UrlExtractionError(
      `Extracted only ${wordCount} words (${body.length} chars) from "${currentUrl.hostname}". The page may rely heavily on client-side scripts or contain no readable article body.`,
      422,
      'INSUFFICIENT_ARTICLE_TEXT',
      { httpStatus: response.status, mimeType: contentType || 'text/html' }
    );
  }

  return {
    url: rawUrl.trim(),
    finalUrl: currentUrl.toString(),
    domain: currentUrl.hostname,
    protocol: currentUrl.protocol.replace(':', '').toUpperCase(),
    pathname: currentUrl.pathname || '/',
    title: title.slice(0, 480),
    publisher: publisher.slice(0, 280),
    author: author.slice(0, 280),
    publishedDate,
    description,
    body: body.slice(0, 18000),
    httpStatus: response.status,
    mimeType: contentType || 'text/html',
    extractionMethod: 'html_scraper',
  };
}

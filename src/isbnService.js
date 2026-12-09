// Multi-source 100% FREE ISBN metadata lookup service:
// Turkish Bookstores (best coverage for Turkish ISBNs 978-975 / 978-605 / 978-625):
//   1. BKM Kitap (T-Soft PRODUCT_DATA + product page)
//   2. Kitapsepeti (T-Soft PRODUCT_DATA + product page)
//   3. Pandora (JSON search API /api/search + product JSON-LD)
//   4. D&R (exact ISBN redirect + product JSON-LD)
// Global Sources:
//   5. ISBNSearch.org (https://isbnsearch.org/isbn/{isbn})
//   6. Google Books API (free tier; optional free API key via settings/env)
//   7. Open Library (Books API + Search API + Editions ISBN API)

const CATEGORY_MAP = [
  [/çizgi roman|cizgi roman|manga|anime|comic|graphic novel/i, 'Gençlik'],
  [/roman|fiction|novel/i, 'Roman'],
  [/şiir|siir|poetry|poem/i, 'Şiir'],
  [/tarih|history/i, 'Tarih'],
  [/bilim|science|fizik|physics|kimya|chemistry|biyoloji|biology|matematik|math/i, 'Bilim'],
  [/felsefe|philosophy|psikoloji|psychology|sosyoloji/i, 'Felsefe & Psikoloji'],
  [/biyografi|biography|autobiography|memoir|anı|ani/i, 'Biyografi & Anı'],
  [/öykü|oyku|hikaye|hikâye|story|stories|short/i, 'Öykü'],
  [/edebiyat|literature|klasik|classics|tiyatro|drama|deneme/i, 'Edebiyat'],
  [/ders|sınav|sinav|kaynak|eğitim|egitim|education|textbook|reference|ansiklopedi|encyclopedia|hazırlık|hazirlik/i, 'Kaynak & Ders'],
  [/yabancı dil|yabanci dil|sözlük|sozluk|language|dictionary|english|ingilizce/i, 'Yabancı Dil'],
  [/sanat|müzik|muzik|art|music|sinema/i, 'Sanat'],
  [/din|mitoloji|religion|mythology/i, 'Din & Mitoloji'],
  [/gençlik|genclik|çocuk|cocuk|young adult|juvenile|children/i, 'Gençlik'],
];

const BROWSER_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'tr-TR,tr;q=0.9,en-US;q=0.8,en;q=0.7',
};

const NAMED_ENTITIES = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ccedil: 'ç',
  Ccedil: 'Ç',
  ouml: 'ö',
  Ouml: 'Ö',
  uuml: 'ü',
  Uuml: 'Ü',
  rsquo: "'",
  lsquo: "'",
  rdquo: '"',
  ldquo: '"',
  ndash: '-',
  mdash: '-',
};

export function decodeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&([a-zA-Z]+);/g, (m, name) => NAMED_ENTITIES[name] ?? m);
}

export function stripTags(html) {
  return decodeHtml(String(html || '').replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeIsbn(raw) {
  if (!raw) return '';
  return String(raw).replace(/[^0-9xX]/g, '').toUpperCase();
}

export function isValidIsbnFormat(isbn) {
  return /^(?:\d{13}|\d{9}[\dX])$/.test(isbn);
}

export function isTurkishIsbn(isbn) {
  return /^(?:978975|978605|978625|975|605|625)/.test(isbn);
}

function mapCategory(rawCategories = []) {
  const joined = Array.isArray(rawCategories)
    ? rawCategories.join(' ')
    : String(rawCategories || '');
  for (const [regex, turkishCat] of CATEGORY_MAP) {
    if (regex.test(joined)) return turkishCat;
  }
  return '';
}

function looksLikeBotChallenge(html) {
  const sample = String(html || '').slice(0, 15000).toLowerCase();
  return (
    html.length < 60000 &&
    (sample.includes('cf-browser-verification') ||
      sample.includes('cf-chl') ||
      sample.includes('challenge-platform') ||
      sample.includes('attention required! | cloudflare') ||
      sample.includes('g-recaptcha') ||
      sample.includes('h-captcha') ||
      sample.includes('verify you are human') ||
      sample.includes('just a moment...') ||
      sample.includes('bm-verify') ||
      sample.includes('the requested url was rejected'))
  );
}

let activeFetch = (...args) => globalThis.fetch(...args);

export function setHttpFetcher(fn) {
  if (typeof fn === 'function') {
    activeFetch = fn;
  }
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 9000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await activeFetch(url, {
      redirect: 'follow',
      ...options,
      signal: controller.signal,
    });
    return { res, errorReason: null };
  } catch (err) {
    const code = err?.cause?.code || err?.code || err?.name || 'fetch_error';
    return {
      res: null,
      errorReason: code === 'AbortError' ? 'timeout' : `net:${code}`,
    };
  } finally {
    clearTimeout(timer);
  }
}

async function fetchHtmlPage(url, timeoutMs = 9000) {
  const { res, errorReason } = await fetchWithTimeout(url, { headers: BROWSER_HEADERS }, timeoutMs);
  if (!res) return { ok: false, reason: errorReason || 'network_error' };
  if (res.status === 403 || res.status === 429 || res.status === 503) {
    return { ok: false, reason: `http_${res.status}` };
  }
  if (!res.ok) return { ok: false, reason: `http_${res.status}` };
  try {
    const rawBytes = new Uint8Array(await res.arrayBuffer());
    const headerCharset = res.headers.get('content-type')?.match(/charset=([\w-]+)/i)?.[1];
    const metaCharset = new TextDecoder('latin1')
      .decode(rawBytes.slice(0, 3000))
      .match(/charset=["']?([\w-]+)/i)?.[1];
    const charset = (headerCharset || metaCharset || 'utf-8').toLowerCase();
    let html;
    try {
      html = new TextDecoder(charset).decode(rawBytes);
    } catch {
      html = new TextDecoder('utf-8').decode(rawBytes);
    }
    if (!html || looksLikeBotChallenge(html)) {
      return { ok: false, reason: 'bot_protection' };
    }
    return { ok: true, html, url: res.url };
  } catch {
    return { ok: false, reason: 'decode_error' };
  }
}

async function fetchJsonEndpoint(url, extraHeaders = {}, timeoutMs = 8000) {
  const { res, errorReason } = await fetchWithTimeout(
    url,
    {
      headers: {
        'User-Agent': BROWSER_HEADERS['User-Agent'],
        Accept: 'application/json',
        'Accept-Language': 'tr-TR,tr;q=0.9,en;q=0.8',
        ...extraHeaders,
      },
    },
    timeoutMs
  );
  if (!res) return { ok: false, reason: errorReason || 'network_error' };
  if (!res.ok) return { ok: false, reason: `http_${res.status}` };
  try {
    const data = await res.json();
    return { ok: true, data };
  } catch {
    return { ok: false, reason: 'json_error' };
  }
}

export async function runNetworkDiagnostics() {
  const targets = [
    { name: 'BKM Kitap', url: 'https://www.bkmkitap.com/arama?q=9786059520775' },
    { name: 'Kitapsepeti', url: 'https://www.kitapsepeti.com/arama?q=9789753638029' },
    { name: 'Pandora', url: 'https://www.pandora.com.tr/api/search?q=9789753638029' },
    { name: 'Open Library', url: 'https://openlibrary.org/isbn/9780140328721.json' },
    { name: 'GitHub Güncelleme (latest.yml)', url: 'https://github.com/mehmet-arch/trying-new-thnigs/releases/latest/download/latest.yml' },
  ];

  const checks = await Promise.all(
    targets.map(async (t) => {
      const t0 = Date.now();
      const { res, errorReason } = await fetchWithTimeout(
        t.url,
        { headers: BROWSER_HEADERS },
        7000
      );
      const ms = Date.now() - t0;
      if (!res) {
        return { name: t.name, ok: false, status: errorReason, ms };
      }
      return { name: t.name, ok: res.ok, status: `HTTP ${res.status}`, ms };
    })
  );
  return checks;
}

function extractJsonLdObjects(html) {
  const out = [];
  const regex = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = regex.exec(html)) !== null) {
    const raw = m[1].trim();
    let parsed = null;
    try {
      parsed = JSON.parse(raw);
    } catch {
      try {
        parsed = JSON.parse(raw.replace(/[\u0000-\u001f]+/g, ' '));
      } catch {
        // ignore malformed JSON-LD block
      }
    }
    if (!parsed) continue;
    const stack = [parsed];
    while (stack.length) {
      const node = stack.pop();
      if (Array.isArray(node)) {
        stack.push(...node);
      } else if (node && typeof node === 'object') {
        out.push(node);
        for (const v of Object.values(node)) {
          if (v && typeof v === 'object') stack.push(v);
        }
      }
    }
  }
  return out;
}

function extractBookFromJsonLd(html, isbn) {
  const nodes = extractJsonLdObjects(html).filter((o) => {
    const types = [].concat(o['@type'] || []).map((t) => String(t).toLowerCase());
    return types.includes('book') || types.includes('product');
  });
  if (nodes.length === 0) return null;

  const exact = nodes.find((o) =>
    [o.isbn, o.gtin13, o.gtin, o.sku]
      .filter(Boolean)
      .some((val) => normalizeIsbn(val) === isbn)
  );
  const obj = exact || nodes[0];

  const readName = (v) => {
    if (!v) return '';
    if (typeof v === 'string') return stripTags(v);
    if (Array.isArray(v)) return v.map(readName).filter(Boolean).join(', ');
    if (typeof v === 'object' && v.name) return stripTags(v.name);
    return '';
  };

  const book_name = readName(obj.name);
  const author = readName(obj.author);
  const publisher = readName(obj.publisher) || readName(obj.brand);
  const page_number = parseInt(String(obj.numberOfPages || 0), 10) || 0;
  const cover_url = Array.isArray(obj.image)
    ? String(obj.image[0] || '')
    : typeof obj.image === 'string'
      ? obj.image
      : obj.image?.url || '';

  return {
    exactIsbnMatch: Boolean(exact),
    book_name,
    author,
    publisher,
    page_number,
    category: mapCategory(readName(obj.genre || obj.category)),
    cover_url,
  };
}

function extractTurkishPageCount(html) {
  const visible = stripTags(
    String(html || '').replace(/<(script|style|noscript)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
  );
  const m = visible.match(/Sayfa\s+Sayısı\s*:?\s*(\d{1,5})\b/i);
  return m ? parseInt(m[1], 10) || 0 : 0;
}

function extractTurkishField(visibleText, labelPattern) {
  const regex = new RegExp(`${labelPattern}\\s*:\\s*([^|\\n]{2,80})`, 'i');
  const m = visibleText.match(regex);
  return m ? m[1].trim() : '';
}

// ============================================================================
// 1 & 2. T-Soft Turkish Bookstores (BKM Kitap & Kitapsepeti)
// ============================================================================
export function parseTsoftProductData(html) {
  const out = [];
  if (!html) return out;

  const decodeJsString = (str) =>
    str.replace(/\\(u[0-9a-fA-F]{4}|x[0-9a-fA-F]{2}|[\s\S])/g, (_, esc) => {
      if (esc.length > 1) return String.fromCharCode(parseInt(esc.slice(1), 16));
      const map = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', 0: '\0' };
      return map[esc] ?? esc;
    });

  const regex = /PRODUCT_DATA\.push\(\s*JSON\.parse\(\s*'((?:[^'\\]|\\.)*)'\s*\)\s*\)/g;
  let m;
  while ((m = regex.exec(html)) !== null) {
    try {
      const obj = JSON.parse(decodeJsString(m[1]));
      if (obj && typeof obj === 'object') out.push(obj);
    } catch {
      // skip malformed entry
    }
  }
  return out;
}

export function parseTsoftProductPageHtml(html, isbn, sourceName, seed = {}) {
  if (!html || looksLikeBotChallenge(html)) return null;

  const ld = extractBookFromJsonLd(html, isbn);
  const visible = stripTags(
    html.replace(/<(script|style|noscript)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
  );

  // Check if page actually matches the ISBN
  const isbnPresent =
    ld?.exactIsbnMatch ||
    normalizeIsbn(seed.code) === isbn ||
    html.includes(isbn) ||
    visible.replace(/[-\s]/g, '').includes(isbn);
  if (!isbnPresent) return null;

  const h1Match =
    html.match(/<h1[^>]*id=["']productName["'][^>]*>([\s\S]*?)<\/h1>/i) ||
    html.match(/<h1[^>]*class=["'][^"']*product-name[^"']*["'][^>]*>([\s\S]*?)<\/h1>/i) ||
    html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);

  const book_name =
    ld?.book_name ||
    (seed.name ? stripTags(seed.name) : '') ||
    (h1Match ? stripTags(h1Match[1]) : '');
  if (!book_name) return null;

  // Author on T-Soft bookstores (model-title / product-author / seed.model)
  const authorHtmlMatch =
    html.match(/id=["']productModelText["'][^>]*>([\s\S]*?)<\/[^>]+>/i) ||
    html.match(/class=["'][^"']*(?:product-author|model-title|brand-model)[^"']*["'][^>]*>([\s\S]*?)<\/a>/i) ||
    html.match(/Yazar\s*:?\s*<\/[^>]+>\s*<[^>]+>([\s\S]*?)<\//i);

  // Publisher on T-Soft bookstores (brand-title / product-publisher / seed.brand)
  const pubHtmlMatch =
    html.match(/id=["']productBrandText["'][^>]*>([\s\S]*?)<\/[^>]+>/i) ||
    html.match(/class=["'][^"']*(?:product-publisher|brand-title)[^"']*["'][^>]*>([\s\S]*?)<\/a>/i) ||
    html.match(/Yayınevi\s*:?\s*<\/[^>]+>\s*<[^>]+>([\s\S]*?)<\//i);

  const author =
    ld?.author ||
    (authorHtmlMatch ? stripTags(authorHtmlMatch[1]) : '') ||
    (seed.model ? stripTags(seed.model) : '');

  const publisher =
    ld?.publisher ||
    (pubHtmlMatch ? stripTags(pubHtmlMatch[1]) : '') ||
    (seed.brand ? stripTags(seed.brand) : '');

  const page_number = ld?.page_number || extractTurkishPageCount(html);
  const rawGenre =
    extractTurkishField(visible, 'Türü') ||
    seed.category ||
    ld?.category ||
    '';

  const imgMatch = html.match(
    /<meta[^>]*property=["']og:image["'][^>]*content=["']([^"']+)["']/i
  );
  const cover_url = ld?.cover_url || (imgMatch ? decodeHtml(imgMatch[1]) : '') || seed.image || '';

  return {
    source: sourceName,
    isbn,
    book_name,
    author,
    publisher,
    page_number,
    category: mapCategory(rawGenre),
    cover_url,
  };
}

async function fetchFromTsoftStore(domain, sourceName, isbn) {
  const searchRes = await fetchHtmlPage(`https://${domain}/arama?q=${encodeURIComponent(isbn)}`);
  if (!searchRes.ok) return { result: null, status: searchRes.reason };

  // Case A: search page redirected directly to product page
  const direct = parseTsoftProductPageHtml(searchRes.html, isbn, sourceName);
  if (direct && (direct.author || direct.publisher || direct.page_number > 0)) {
    return { result: direct, status: 'found' };
  }

  // Case B: parse T-Soft PRODUCT_DATA entries from search page
  const products = parseTsoftProductData(searchRes.html);
  const matched =
    products.find((p) => normalizeIsbn(p.code) === isbn || normalizeIsbn(p.barcode) === isbn) ||
    products[0];

  if (matched && matched.url) {
    const productUrl = matched.url.startsWith('http')
      ? matched.url
      : `https://${domain}/${String(matched.url).replace(/^\//, '')}`;
    const prodRes = await fetchHtmlPage(productUrl);
    if (prodRes.ok) {
      const parsed = parseTsoftProductPageHtml(prodRes.html, isbn, sourceName, matched);
      if (parsed) return { result: parsed, status: 'found' };
    }
    // Even if product page fetch failed, return metadata from PRODUCT_DATA if exact ISBN match
    if (normalizeIsbn(matched.code) === isbn && matched.name) {
      return {
        result: {
          source: sourceName,
          isbn,
          book_name: stripTags(matched.name),
          author: stripTags(matched.model || ''),
          publisher: stripTags(matched.brand || ''),
          page_number: 0,
          category: mapCategory(matched.category || ''),
          cover_url: matched.image || '',
        },
        status: 'found',
      };
    }
  }

  // Case C: fallback regex for product link on search page if JSON-LD exists
  const ld = extractBookFromJsonLd(searchRes.html, isbn);
  if (ld && ld.exactIsbnMatch && ld.book_name) {
    return {
      result: {
        source: sourceName,
        isbn,
        book_name: ld.book_name,
        author: ld.author,
        publisher: ld.publisher,
        page_number: ld.page_number,
        category: ld.category,
        cover_url: ld.cover_url,
      },
      status: 'found',
    };
  }

  return { result: null, status: 'not_found' };
}

// ============================================================================
// 3. Pandora (https://www.pandora.com.tr/api/search?q={isbn})
// ============================================================================
async function fetchFromPandora(isbn) {
  const searchRes = await fetchJsonEndpoint(
    `https://www.pandora.com.tr/api/search?q=${encodeURIComponent(isbn)}`
  );
  if (!searchRes.ok) return { result: null, status: searchRes.reason };

  const items = Array.isArray(searchRes.data) ? searchRes.data : [];
  const hit = items.find(
    (x) => normalizeIsbn(x.desc) === isbn || String(x.category).toUpperCase() === 'ISBN'
  );
  if (!hit || !hit.id) return { result: null, status: 'not_found' };

  const pageRes = await fetchHtmlPage(`https://www.pandora.com.tr/kitap/${encodeURIComponent(hit.id)}`);
  if (pageRes.ok) {
    const ld = extractBookFromJsonLd(pageRes.html, isbn);
    const pages = ld?.page_number || extractTurkishPageCount(pageRes.html);
    const title = ld?.book_name || stripTags(hit.title || '');
    if (title) {
      return {
        result: {
          source: 'Pandora',
          isbn,
          book_name: title,
          author: ld?.author || '',
          publisher: ld?.publisher || '',
          page_number: pages,
          category: ld?.category || '',
          cover_url: ld?.cover_url || '',
        },
        status: 'found',
      };
    }
  }

  if (hit.title) {
    return {
      result: {
        source: 'Pandora',
        isbn,
        book_name: stripTags(hit.title),
        author: '',
        publisher: '',
        page_number: 0,
        category: '',
        cover_url: '',
      },
      status: 'found',
    };
  }
  return { result: null, status: 'not_found' };
}

// ============================================================================
// 4. D&R (https://www.dr.com.tr/search?q={isbn})
// ============================================================================
export function parseDrProductHtml(html, isbn) {
  if (!html || looksLikeBotChallenge(html)) return null;
  const ld = extractBookFromJsonLd(html, isbn);
  if (!ld || !ld.book_name) return null;
  if (!ld.exactIsbnMatch && !html.includes(isbn)) return null;

  const page_number = ld.page_number || extractTurkishPageCount(html);
  return {
    source: 'D&R',
    isbn,
    book_name: ld.book_name,
    author: ld.author,
    publisher: ld.publisher,
    page_number,
    category: ld.category,
    cover_url: ld.cover_url,
  };
}

async function fetchFromDr(isbn) {
  const res = await fetchHtmlPage(`https://www.dr.com.tr/search?q=${encodeURIComponent(isbn)}`);
  if (!res.ok) return { result: null, status: res.reason };

  const parsed = parseDrProductHtml(res.html, isbn);
  if (parsed) return { result: parsed, status: 'found' };

  // If search results page instead of redirect, follow first /kitap/... link
  const linkMatch = res.html.match(/href=["'](\/kitap\/[^"']+)["']/i);
  if (linkMatch) {
    const prodRes = await fetchHtmlPage(`https://www.dr.com.tr${decodeHtml(linkMatch[1])}`);
    if (prodRes.ok) {
      const p2 = parseDrProductHtml(prodRes.html, isbn);
      if (p2) return { result: p2, status: 'found' };
    }
  }
  return { result: null, status: 'not_found' };
}

// ============================================================================
// 5. ISBNSearch.org Parser & Fetcher (https://isbnsearch.org/isbn/{isbn})
// ============================================================================
export function parseIsbnSearchHtml(html, isbn) {
  if (!html || looksLikeBotChallenge(html)) return null;

  const bookInfoMatch = html.match(
    /<div[^>]*class=["'][^"']*bookinfo[^"']*["'][^>]*>([\s\S]*?)<\/div>/i
  );
  const section = bookInfoMatch ? bookInfoMatch[1] : html;

  const headingMatch =
    section.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i) ||
    section.match(/<h2[^>]*>([\s\S]*?)<\/h2>/i);
  let book_name = headingMatch ? stripTags(headingMatch[1]) : '';

  if (!book_name) {
    const titleTag = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    if (titleTag) {
      book_name = stripTags(titleTag[1])
        .replace(/\s*\|\s*ISBN\s*Search.*$/i, '')
        .replace(/^ISBN\s*\d+\s*[-:]\s*/i, '')
        .trim();
    }
  }

  if (
    !book_name ||
    /isbn\s*search|book not found|page not found|404|search for books/i.test(book_name)
  ) {
    return null;
  }

  const fields = {};
  const pRegex = /<p[^>]*>([\s\S]*?)<\/p>/gi;
  let m;
  while ((m = pRegex.exec(section)) !== null) {
    const text = stripTags(m[1]);
    const colonIdx = text.indexOf(':');
    if (colonIdx === -1) continue;
    const key = text.slice(0, colonIdx).trim().toLowerCase();
    const val = text.slice(colonIdx + 1).trim();
    if (key && val) fields[key] = val;
  }

  const author = (fields['author'] || fields['authors'] || '')
    .replace(/\s*;\s*/g, ', ')
    .trim();
  const publisher = (fields['publisher'] || '').trim();
  const pagesRaw = fields['pages'] || fields['page count'] || fields['length'] || '';
  const pageMatch = pagesRaw.match(/\d+/);
  const page_number = pageMatch ? parseInt(pageMatch[0], 10) : 0;

  const imgMatch =
    html.match(
      /<div[^>]*class=["'][^"']*(?:thumbnail|image)[^"']*["'][^>]*>[\s\S]*?<img[^>]*src=["']([^"']+)["']/i
    ) || html.match(/<meta[^>]*property=["']og:image["'][^>]*content=["']([^"']+)["']/i);
  const cover_url = imgMatch ? decodeHtml(imgMatch[1]) : '';

  if (!author && !publisher && !fields['isbn-13'] && !fields['isbn-10']) {
    return null;
  }

  return {
    source: 'ISBNSearch.org',
    isbn,
    book_name,
    author,
    publisher,
    page_number,
    category: mapCategory(fields['subject'] || fields['category'] || fields['genre'] || ''),
    cover_url,
  };
}

async function fetchFromIsbnSearch(isbn) {
  const res = await fetchHtmlPage(`https://isbnsearch.org/isbn/${encodeURIComponent(isbn)}`);
  if (!res.ok) return { result: null, status: res.reason };
  const parsed = parseIsbnSearchHtml(res.html, isbn);
  return { result: parsed, status: parsed ? 'found' : 'not_found' };
}

// ============================================================================
// 6. Kitapyurdu Product HTML Parser (kept exported for tests & optional enrichment)
// ============================================================================
export function parseKitapyurduSearchHtml(html) {
  if (!html) return null;
  const match = html.match(
    /(?:https?:\/\/(?:www\.)?kitapyurdu\.com)?(\/kitap\/[^"'\s<>]+\/\d+\.html)/i
  );
  if (!match) return null;
  const path = decodeHtml(match[1]);
  return `https://www.kitapyurdu.com${path}`;
}

export function parseKitapyurduProductHtml(html, isbn) {
  if (!html || looksLikeBotChallenge(html)) return null;
  const ld = extractBookFromJsonLd(html, isbn);

  let book_name = ld?.book_name || '';
  let author = ld?.author || '';
  let publisher = ld?.publisher || '';
  let page_number = ld?.page_number || 0;
  const cover_url = ld?.cover_url || '';
  const categories = ld?.category ? [ld.category] : [];

  if (!book_name) {
    const h1 =
      html.match(/<h1[^>]*class=["'][^"']*pr_header__heading[^"']*["'][^>]*>([\s\S]*?)<\/h1>/i) ||
      html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
    if (h1) book_name = stripTags(h1[1]);
  }
  if (!author) {
    const authMatch = html.match(
      /<div[^>]*class=["'][^"']*pr_producers__manufacturer[^"']*["'][^>]*>([\s\S]*?)<\/div>/i
    );
    if (authMatch) author = stripTags(authMatch[1]);
  }
  if (!publisher) {
    const pubMatch = html.match(
      /<div[^>]*class=["'][^"']*pr_producers__publisher[^"']*["'][^>]*>([\s\S]*?)<\/div>/i
    );
    if (pubMatch) publisher = stripTags(pubMatch[1]);
  }
  if (!page_number) {
    page_number = extractTurkishPageCount(html);
  }
  const catBlock = html.match(/İlgili\s+Kategoriler[\s\S]{0,600}/i);
  if (catBlock) categories.push(stripTags(catBlock[0]));

  if (!book_name) return null;
  return {
    source: 'Kitapyurdu',
    isbn,
    book_name,
    author,
    publisher,
    page_number,
    category: mapCategory(categories),
    cover_url,
  };
}

// ============================================================================
// 7. Google Books API (free tier + optional free API key)
// ============================================================================
function extractGoogleBookInfo(data, isbn) {
  if (!data || !Array.isArray(data.items) || data.items.length === 0) return null;

  const exact = data.items.find((item) =>
    (item.volumeInfo?.industryIdentifiers || []).some(
      (id) => normalizeIsbn(id.identifier) === isbn
    )
  );
  const info = (exact || data.items[0]).volumeInfo || {};
  const title = info.subtitle
    ? `${info.title || ''}: ${info.subtitle}`.trim()
    : (info.title || '').trim();
  if (!title) return null;

  const cover =
    info.imageLinks?.thumbnail?.replace(/^http:/, 'https:') ||
    info.imageLinks?.smallThumbnail?.replace(/^http:/, 'https:') ||
    '';

  return {
    source: 'Google Books',
    isbn,
    book_name: title,
    author: Array.isArray(info.authors) ? info.authors.join(', ') : '',
    publisher: info.publisher || '',
    page_number: Number.isFinite(info.pageCount) ? info.pageCount : 0,
    category: mapCategory(Array.isArray(info.categories) ? info.categories : []),
    cover_url: cover,
  };
}

async function fetchFromGoogleBooks(isbn, apiKey = '') {
  const keyParam = apiKey ? `&key=${encodeURIComponent(apiKey)}` : '';
  const r1 = await fetchJsonEndpoint(
    `https://www.googleapis.com/books/v1/volumes?q=isbn:${encodeURIComponent(isbn)}${keyParam}`
  );
  if (!r1.ok) return { result: null, status: r1.reason };

  const p1 = extractGoogleBookInfo(r1.data, isbn);
  if (p1) return { result: p1, status: 'found' };

  const r2 = await fetchJsonEndpoint(
    `https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(isbn)}&maxResults=3${keyParam}`
  );
  if (!r2.ok) return { result: null, status: r2.reason };

  const p2 = extractGoogleBookInfo(r2.data, isbn);
  return { result: p2, status: p2 ? 'found' : 'not_found' };
}

// ============================================================================
// 8. Open Library (Books API + Search API + ISBN Editions API)
// ============================================================================
async function fetchFromOpenLibrary(isbn) {
  const key = `ISBN:${isbn}`;
  const [booksRes, searchRes, editionRes] = await Promise.all([
    fetchJsonEndpoint(
      `https://openlibrary.org/api/books?bibkeys=${encodeURIComponent(key)}&format=json&jscmd=data`
    ),
    fetchJsonEndpoint(
      `https://openlibrary.org/search.json?isbn=${encodeURIComponent(isbn)}&limit=1`
    ),
    fetchJsonEndpoint(`https://openlibrary.org/isbn/${encodeURIComponent(isbn)}.json`),
  ]);

  const bInfo = booksRes.ok ? booksRes.data?.[key] || null : null;
  const sDoc = searchRes.ok ? searchRes.data?.docs?.[0] || null : null;
  const eInfo = editionRes.ok && editionRes.data?.title ? editionRes.data : null;

  if (!bInfo && !sDoc && !eInfo) {
    const anyReachable = booksRes.ok || searchRes.ok || editionRes.ok;
    return { result: null, status: anyReachable ? 'not_found' : booksRes.reason || 'network_error' };
  }

  const rawTitle = bInfo?.title || eInfo?.title || sDoc?.title || '';
  const subtitle = bInfo?.subtitle || eInfo?.subtitle || '';
  const book_name = subtitle ? `${rawTitle}: ${subtitle}`.trim() : rawTitle.trim();
  if (!book_name) return { result: null, status: 'not_found' };

  const authors =
    (Array.isArray(bInfo?.authors)
      ? bInfo.authors.map((a) => a.name).filter(Boolean).join(', ')
      : '') ||
    (Array.isArray(sDoc?.author_name) ? sDoc.author_name.join(', ') : '');

  const publishers =
    (Array.isArray(bInfo?.publishers)
      ? bInfo.publishers.map((p) => p.name).filter(Boolean).join(', ')
      : '') ||
    (Array.isArray(eInfo?.publishers) ? eInfo.publishers.join(', ') : '') ||
    (Array.isArray(sDoc?.publisher) ? sDoc.publisher[0] || '' : '');

  const page_number =
    (Number.isFinite(bInfo?.number_of_pages) ? bInfo.number_of_pages : 0) ||
    (Number.isFinite(eInfo?.number_of_pages) ? eInfo.number_of_pages : 0) ||
    (Number.isFinite(sDoc?.number_of_pages_median) ? sDoc.number_of_pages_median : 0);

  const subjects = [
    ...(Array.isArray(bInfo?.subjects) ? bInfo.subjects.map((s) => s.name || s) : []),
    ...(Array.isArray(sDoc?.subject) ? sDoc.subject : []),
  ];

  const cover_url = bInfo?.cover?.medium || bInfo?.cover?.small || bInfo?.cover?.large || '';

  return {
    result: {
      source: 'Open Library',
      isbn,
      book_name,
      author: authors,
      publisher: publishers,
      page_number,
      category: mapCategory(subjects),
      cover_url,
    },
    status: 'found',
  };
}

// ============================================================================
// Unified Multi-Source Lookup & Smart Merge
// ============================================================================
export async function lookupIsbnMetadata(rawIsbn, options = {}) {
  const isbn = normalizeIsbn(rawIsbn);
  if (!isValidIsbnFormat(isbn)) {
    return {
      found: false,
      isbn,
      error: 'Geçersiz ISBN formatı. ISBN 10 veya 13 haneli olmalıdır.',
    };
  }

  const googleApiKey = options.googleApiKey || process.env.GOOGLE_BOOKS_API_KEY || '';
  const turkish = isTurkishIsbn(isbn);

  const [bkm, kitapsepeti, pandora, dr, isbnSearch, google, openLib] = await Promise.all([
    fetchFromTsoftStore('www.bkmkitap.com', 'BKM Kitap', isbn),
    fetchFromTsoftStore('www.kitapsepeti.com', 'Kitapsepeti', isbn),
    fetchFromPandora(isbn),
    fetchFromDr(isbn),
    fetchFromIsbnSearch(isbn),
    fetchFromGoogleBooks(isbn, googleApiKey),
    fetchFromOpenLibrary(isbn),
  ]);

  const diagnostics = [
    { source: 'BKM Kitap', status: bkm.status },
    { source: 'Kitapsepeti', status: kitapsepeti.status },
    { source: 'Pandora', status: pandora.status },
    { source: 'D&R', status: dr.status },
    { source: 'ISBNSearch.org', status: isbnSearch.status },
    { source: 'Google Books', status: google.status },
    { source: 'Open Library', status: openLib.status },
  ];

  // Prioritize Turkish sources for Turkish ISBNs (978-975 / 978-605 / 978-625)
  const ordered = (
    turkish
      ? [bkm.result, kitapsepeti.result, pandora.result, dr.result, google.result, isbnSearch.result, openLib.result]
      : [google.result, isbnSearch.result, openLib.result, bkm.result, pandora.result, kitapsepeti.result, dr.result]
  ).filter(Boolean);

  if (ordered.length === 0) {
    return {
      found: false,
      isbn,
      diagnostics,
      external_links: {
        bkmkitap: `https://www.bkmkitap.com/arama?q=${isbn}`,
        kitapsepeti: `https://www.kitapsepeti.com/arama?q=${isbn}`,
        isbnsearch: `https://isbnsearch.org/isbn/${isbn}`,
      },
      error:
        'Bu ISBN için çevrimiçi kaynaklarda (BKM Kitap, Kitapsepeti, Pandora, D&R, ISBNSearch.org, Google Books, Open Library) kayıt bulunamadı. Bilgileri manuel girebilirsiniz.',
    };
  }

  const pick = (field) => {
    for (const item of ordered) {
      const val = item[field];
      if (typeof val === 'number' && val > 0) return val;
      if (typeof val === 'string' && val.trim() !== '') return val.trim();
    }
    return typeof ordered[0][field] === 'number' ? 0 : '';
  };

  return {
    found: true,
    sources: ordered.map((x) => x.source),
    diagnostics,
    book: {
      isbn,
      barcode: isbn,
      book_name: pick('book_name'),
      author: pick('author'),
      publisher: pick('publisher'),
      page_number: pick('page_number') || 0,
      category: pick('category'),
      cover_url: pick('cover_url'),
    },
  };
}

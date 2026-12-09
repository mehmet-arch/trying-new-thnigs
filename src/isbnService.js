// Multi-source ISBN metadata lookup service:
// 1. Kitapyurdu (best coverage for Turkish books: 978-975 / 978-605 / 978-625)
// 2. ISBNSearch.org (https://isbnsearch.org/isbn/{isbn})
// 3. Google Books API (supports optional API key via GOOGLE_BOOKS_API_KEY or settings)
// 4. Open Library (Books API + Search API + Editions ISBN API)

const CATEGORY_MAP = [
  [/roman|fiction|novel/i, 'Roman'],
  [/şiir|siir|poetry|poem/i, 'Şiir'],
  [/tarih|history/i, 'Tarih'],
  [/bilim|science|fizik|physics|kimya|chemistry|biyoloji|biology|matematik|math/i, 'Bilim'],
  [/felsefe|philosophy|psikoloji|psychology|sosyoloji/i, 'Felsefe & Psikoloji'],
  [/biyografi|biography|autobiography|memoir|anı|ani/i, 'Biyografi & Anı'],
  [/öykü|oyku|hikaye|hikâye|story|stories|short/i, 'Öykü'],
  [/edebiyat|literature|klasik|classics|tiyatro|drama|deneme/i, 'Edebiyat'],
  [/ders|sınav|sinav|kaynak|eğitim|egitim|education|textbook|reference|ansiklopedi|encyclopedia/i, 'Kaynak & Ders'],
  [/yabancı dil|yabanci dil|sözlük|sozluk|language|dictionary|english|ingilizce/i, 'Yabancı Dil'],
  [/sanat|müzik|muzik|art|music|sinema/i, 'Sanat'],
  [/din|mitoloji|religion|mythology/i, 'Din & Mitoloji'],
  [/gençlik|genclik|çocuk|cocuk|young adult|juvenile|children/i, 'Gençlik'],
];

const BROWSER_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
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
  const joined = Array.isArray(rawCategories) ? rawCategories.join(' ') : String(rawCategories || '');
  for (const [regex, turkishCat] of CATEGORY_MAP) {
    if (regex.test(joined)) return turkishCat;
  }
  return '';
}

function looksLikeBotChallenge(html) {
  const sample = String(html || '').slice(0, 6000).toLowerCase();
  return (
    sample.includes('cf-browser-verification') ||
    sample.includes('challenge-platform') ||
    sample.includes('g-recaptcha') ||
    sample.includes('h-captcha') ||
    sample.includes('verify you are human') ||
    sample.includes('just a moment...') ||
    sample.includes('access denied')
  );
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 7000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      redirect: 'follow',
      ...options,
      signal: controller.signal,
    });
    if (!res.ok) return null;
    return res;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchJsonWithTimeout(url, timeoutMs = 6500) {
  const res = await fetchWithTimeout(
    url,
    {
      headers: {
        'User-Agent': 'LiseKutuphaneApp/1.0 (School Library Manager)',
        Accept: 'application/json',
      },
    },
    timeoutMs
  );
  if (!res) return null;
  try {
    return await res.json();
  } catch {
    return null;
  }
}

async function fetchHtmlWithTimeout(url, timeoutMs = 7000) {
  const res = await fetchWithTimeout(url, { headers: BROWSER_HEADERS }, timeoutMs);
  if (!res) return null;
  try {
    const html = await res.text();
    if (!html || looksLikeBotChallenge(html)) return null;
    return html;
  } catch {
    return null;
  }
}

// ============================================================================
// 1. ISBNSearch.org Parser & Fetcher (https://isbnsearch.org/isbn/{isbn})
// ============================================================================
export function parseIsbnSearchHtml(html, isbn) {
  if (!html || looksLikeBotChallenge(html)) return null;

  // Locate bookinfo container if present
  const bookInfoMatch = html.match(
    /<div[^>]*class=["'][^"']*bookinfo[^"']*["'][^>]*>([\s\S]*?)<\/div>/i
  );
  const section = bookInfoMatch ? bookInfoMatch[1] : html;

  // Title usually in <h1> or <h2> inside div.bookinfo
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

  // Filter out non-book / not-found pages
  if (
    !book_name ||
    /isbn\s*search|book not found|page not found|404|search for books/i.test(book_name)
  ) {
    return null;
  }

  // Extract <p><strong>Key:</strong> Value</p> pairs inside bookinfo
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

  // Cover image
  const imgMatch =
    html.match(/<div[^>]*class=["'][^"']*(?:thumbnail|image)[^"']*["'][^>]*>[\s\S]*?<img[^>]*src=["']([^"']+)["']/i) ||
    html.match(/<meta[^>]*property=["']og:image["'][^>]*content=["']([^"']+)["']/i);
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
  const html = await fetchHtmlWithTimeout(
    `https://isbnsearch.org/isbn/${encodeURIComponent(isbn)}`
  );
  if (!html) return null;
  return parseIsbnSearchHtml(html, isbn);
}

// ============================================================================
// 2. Kitapyurdu Parser & Fetcher (Best source for Turkish ISBNs)
// ============================================================================
export function parseKitapyurduSearchHtml(html) {
  if (!html) return null;
  // Find first product URL: https://www.kitapyurdu.com/kitap/.../12345.html
  const match = html.match(/https?:\/\/(?:www\.)?kitapyurdu\.com\/kitap\/[^"'\s<>]+\/\d+\.html/i);
  return match ? decodeHtml(match[0]) : null;
}

function extractJsonLdObjects(html) {
  const objects = [];
  const regex = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = regex.exec(html)) !== null) {
    try {
      const parsed = JSON.parse(m[1].trim());
      if (Array.isArray(parsed)) objects.push(...parsed);
      else if (parsed && typeof parsed === 'object') objects.push(parsed);
    } catch {
      // ignore malformed JSON-LD block
    }
  }
  return objects;
}

export function parseKitapyurduProductHtml(html, isbn) {
  if (!html || looksLikeBotChallenge(html)) return null;

  let book_name = '';
  let author = '';
  let publisher = '';
  let page_number = 0;
  let cover_url = '';
  const categories = [];

  // Prefer structured JSON-LD if present
  const jsonLd = extractJsonLdObjects(html);
  for (const obj of jsonLd) {
    const type = String(obj['@type'] || '').toLowerCase();
    if (type.includes('book') || type.includes('product')) {
      if (!book_name && obj.name) book_name = stripTags(obj.name);
      if (!author && obj.author) {
        if (typeof obj.author === 'string') author = stripTags(obj.author);
        else if (Array.isArray(obj.author)) {
          author = obj.author.map((a) => stripTags(a?.name || a)).filter(Boolean).join(', ');
        } else if (obj.author.name) {
          author = stripTags(obj.author.name);
        }
      }
      if (!publisher && obj.publisher) {
        publisher = stripTags(typeof obj.publisher === 'string' ? obj.publisher : obj.publisher.name || '');
      }
      if (!page_number && obj.numberOfPages) {
        const n = parseInt(String(obj.numberOfPages), 10);
        if (Number.isFinite(n) && n > 0) page_number = n;
      }
      if (!cover_url && obj.image) {
        cover_url = Array.isArray(obj.image) ? String(obj.image[0] || '') : String(obj.image);
      }
    }
  }

  // HTML fallbacks for Kitapyurdu product layout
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
    const pageMatch =
      html.match(/Sayfa\s+Sayısı\s*:?\s*<\/td>\s*<td[^>]*>\s*(\d+)/i) ||
      html.match(/Sayfa\s+Sayısı\s*:\s*(\d+)/i);
    if (pageMatch) page_number = parseInt(pageMatch[1], 10) || 0;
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

async function fetchFromKitapyurdu(isbn) {
  const searchHtml = await fetchHtmlWithTimeout(
    `https://www.kitapyurdu.com/index.php?route=product/search&filter_name=${encodeURIComponent(isbn)}`
  );
  if (!searchHtml) return null;

  const productUrl = parseKitapyurduSearchHtml(searchHtml);
  if (!productUrl) return null;

  const productHtml = await fetchHtmlWithTimeout(productUrl);
  if (!productHtml) return null;

  return parseKitapyurduProductHtml(productHtml, isbn);
}

// ============================================================================
// 3. Google Books API (supports optional API key + fallback search)
// ============================================================================
function extractGoogleBookInfo(data, isbn) {
  if (!data || !Array.isArray(data.items) || data.items.length === 0) return null;

  // Prefer item whose industryIdentifiers actually contains this ISBN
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
  let data = await fetchJsonWithTimeout(
    `https://www.googleapis.com/books/v1/volumes?q=isbn:${encodeURIComponent(isbn)}${keyParam}`
  );
  let parsed = extractGoogleBookInfo(data, isbn);
  if (parsed) return parsed;

  // Fallback query without isbn: prefix (sometimes finds Turkish editions missed by isbn: filter)
  data = await fetchJsonWithTimeout(
    `https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(isbn)}&maxResults=3${keyParam}`
  );
  parsed = extractGoogleBookInfo(data, isbn);
  return parsed;
}

// ============================================================================
// 4. Open Library (Books API + ISBN Editions API + Search API)
// ============================================================================
async function fetchFromOpenLibrary(isbn) {
  const key = `ISBN:${isbn}`;
  const [booksData, searchData, editionData] = await Promise.all([
    fetchJsonWithTimeout(
      `https://openlibrary.org/api/books?bibkeys=${encodeURIComponent(key)}&format=json&jscmd=data`
    ),
    fetchJsonWithTimeout(
      `https://openlibrary.org/search.json?isbn=${encodeURIComponent(isbn)}&limit=1`
    ),
    fetchJsonWithTimeout(`https://openlibrary.org/isbn/${encodeURIComponent(isbn)}.json`),
  ]);

  const bInfo = booksData?.[key] || null;
  const sDoc = searchData?.docs?.[0] || null;
  const eInfo = editionData && editionData.title ? editionData : null;

  if (!bInfo && !sDoc && !eInfo) return null;

  const rawTitle = bInfo?.title || eInfo?.title || sDoc?.title || '';
  const subtitle = bInfo?.subtitle || eInfo?.subtitle || '';
  const book_name = subtitle ? `${rawTitle}: ${subtitle}`.trim() : rawTitle.trim();
  if (!book_name) return null;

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

  const cover_url =
    bInfo?.cover?.medium ||
    bInfo?.cover?.small ||
    bInfo?.cover?.large ||
    `https://covers.openlibrary.org/b/isbn/${isbn}-M.jpg?default=false`;

  return {
    source: 'Open Library',
    isbn,
    book_name,
    author: authors,
    publisher: publishers,
    page_number,
    category: mapCategory(subjects),
    cover_url: cover_url.includes('default=false') ? '' : cover_url,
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

  const [kitapyurduRes, isbnSearchRes, googleRes, openLibRes] = await Promise.all([
    fetchFromKitapyurdu(isbn),
    fetchFromIsbnSearch(isbn),
    fetchFromGoogleBooks(isbn, googleApiKey),
    fetchFromOpenLibrary(isbn),
  ]);

  // Order sources by reliability for Turkish vs international books
  const ordered = turkish
    ? [kitapyurduRes, googleRes, isbnSearchRes, openLibRes].filter(Boolean)
    : [googleRes, isbnSearchRes, openLibRes, kitapyurduRes].filter(Boolean);

  if (ordered.length === 0) {
    return {
      found: false,
      isbn,
      external_links: {
        isbnsearch: `https://isbnsearch.org/isbn/${isbn}`,
        kitapyurdu: `https://www.kitapyurdu.com/index.php?route=product/search&filter_name=${isbn}`,
      },
      error:
        'Bu ISBN için çevrimiçi kaynaklarda (Kitapyurdu, ISBNSearch.org, Google Books, Open Library) kayıt bulunamadı veya internet erişimi kısıtlı. Bilgileri manuel girebilirsiniz.',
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

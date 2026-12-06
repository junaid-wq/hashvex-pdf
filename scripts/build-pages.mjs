import fs from 'node:fs';
import path from 'node:path';
import { createServer } from 'vite';

const DOMAIN = 'https://pdf.hashvex.tech';
const TODAY = '2026-12-06';
const DIST_DIR = path.resolve('dist');
const THIN_PRESET_SLUGS = new Set([
  'compress-pdf-under-50kb',
  'compress-pdf-under-100kb',
  'compress-pdf-under-200kb',
  'compress-pdf-under-300kb',
  'compress-pdf-under-500kb',
  'compress-pdf-under-1mb',
  'compress-pdf-under-2mb',
  'reduce-pdf-size-mb-to-kb'
]);

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function pageUrl(slug) {
  return slug ? `${DOMAIN}/${slug}` : `${DOMAIN}/`;
}

function extractBuiltAssets() {
  const builtIndex = fs.readFileSync(path.join(DIST_DIR, 'index.html'), 'utf8');
  const cssLinks = [...builtIndex.matchAll(/<link[^>]+rel="stylesheet"[^>]*>/gi)].map((m) => m[0]);
  const moduleScripts = [...builtIndex.matchAll(/<script[^>]+type="module"[^>]*><\/script>/gi)].map((m) => m[0]);
  return { cssLinks: cssLinks.join('\n  '), moduleScripts: moduleScripts.join('\n  ') };
}

function buildJsonLd(page) {
  const graph = [];
  if (page.kind === 'hub' || page.kind === 'tool') {
    graph.push({
      '@type': 'SoftwareApplication',
      name: page.h1,
      url: pageUrl(page.slug),
      applicationCategory: 'UtilitiesApplication',
      operatingSystem: 'All',
      offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
      description: page.metaDescription,
      dateModified: TODAY,
      publisher: { '@type': 'Organization', name: 'HASHVEX', url: 'https://hashvex.tech/' },
      author: { '@type': 'Person', name: 'Mohammad Junaid', url: 'https://github.com/junaid-wq' }
    });
  }
  if (page.faqs && page.faqs.length > 0) {
    graph.push({
      '@type': 'FAQPage',
      mainEntity: page.faqs.map((f) => ({
        '@type': 'Question',
        name: f.question,
        acceptedAnswer: { '@type': 'Answer', text: f.answer }
      }))
    });
  }
  if (graph.length === 0) return '';
  return `<script type="application/ld+json">\n${JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }, null, 2)}\n  </script>`;
}

function renderHtml(page, pageMap, assets) {
  const canonical = pageUrl(page.slug);
  const showTool = page.kind === 'hub' || page.kind === 'tool';
  const isThinPreset = THIN_PRESET_SLUGS.has(page.slug);
  const robotsContent = isThinPreset
    ? 'noindex, follow'
    : 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1';

  const toolMount = showTool
    ? `<section aria-label="PDF Compressor Tool">
        <div id="compressor-root"
             data-default-value="${page.defaultTargetValue ?? 200}"
             data-default-unit="${page.defaultTargetUnit ?? 'KB'}"
             data-default-grayscale="${page.defaultGrayscale ? 'true' : 'false'}" data-default-mode="${page.defaultMode ?? 'compress'}">
          <noscript><p class="banner banner-error">JavaScript is required to run the local browser PDF compressor.</p></noscript>
        </div>
      </section>`
    : '';

  const relatedLinksHtml = (page.relatedSlugs || []).map((s) => pageMap.get(s))
    .filter(Boolean)
    .map((p) => `<a class="pill-link" href="/${p.slug}">${escapeHtml(p.h1)}</a>`)
    .join('\n          ');

  const relatedSection = relatedLinksHtml
    ? `<section class="content-section" aria-label="Related PDF Compression Sizes">
        <h2>${page.kind === 'hub' ? 'Preset PDF Size Compressors' : 'Related PDF Size Limits'}</h2>
        <div class="pill-grid">
          ${page.kind !== 'hub' ? '<a class="pill-link" href="/">&larr; Custom Size PDF Compressor (Hub)</a>' : ''}
          <a class="pill-link" href="/redact-pdf">Offline PDF Redactor &amp; Metadata Scrubber</a>
          ${relatedLinksHtml}
        </div>
      </section>`
    : '';

  const faqSection =
    page.faqs && page.faqs.length > 0
      ? `<section class="content-section" aria-label="Frequently Asked Questions">
          <h2>Frequently Asked Questions</h2>
          <div class="faq-list">
            ${page.faqs
              .map(
                (f) => `<article class="faq-item">
              <h3>${escapeHtml(f.question)}</h3>
              <p>${escapeHtml(f.answer)}</p>
            </article>`
              )
              .join('\n            ')}
          </div>
        </section>`
      : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(page.title)}</title>
  <meta name="description" content="${escapeHtml(page.metaDescription)}" />
  <meta name="robots" content="${robotsContent}" />
  <meta name="author" content="Mohammad Junaid" />
  <meta name="application-name" content="Hashvex PDF" />
  <meta name="theme-color" content="#05060A" />
  <link rel="canonical" href="${canonical}" />
  <meta property="og:type" content="website" />
  <meta property="og:site_name" content="Hashvex PDF" />
  <meta property="og:locale" content="en_US" />
  <meta property="og:title" content="${escapeHtml(page.title)}" />
  <meta property="og:description" content="${escapeHtml(page.metaDescription)}" />
  <meta property="og:url" content="${canonical}" />
  <meta property="og:image" content="https://pdf.hashvex.tech/og-card.svg" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${escapeHtml(page.title)}" />
  <meta name="twitter:description" content="${escapeHtml(page.metaDescription)}" />
  <meta name="twitter:image" content="https://pdf.hashvex.tech/og-card.svg" />
  <meta name="google-adsense-account" content="ca-pub-4317028384309274" />
  <script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-4317028384309274" crossorigin="anonymous"></script>
  ${buildJsonLd(page)}
  ${assets.cssLinks}
  <script type="application/ld+json">${JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Hashvex Tech', item: 'https://hashvex.tech/' },
      { '@type': 'ListItem', position: 2, name: 'Compress PDF', item: 'https://pdf.hashvex.tech/' },
      ...(page.slug ? [{ '@type': 'ListItem', position: 3, name: page.h1, item: pageUrl(page.slug) }] : [])
    ]
  })}</script>
  <script type="application/ld+json">${JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'HowTo',
    name: page.h1,
    description: page.metaDescription,
    totalTime: 'PT10S',
    tool: [{ '@type': 'HowToTool', name: 'Hashvex PDF Browser Compressor' }],
    step: [
      { '@type': 'HowToStep', position: 1, name: 'Select your PDF', text: 'Drop or choose your PDF document in Hashvex PDF. Processing happens 100% locally in your browser.' },
      { '@type': 'HowToStep', position: 2, name: 'Set exact KB or MB target', text: 'Enter your required maximum file size in KB or MB (such as 100 KB, 200 KB, or 1 MB).' },
      { '@type': 'HowToStep', position: 3, name: 'Download compressed PDF', text: 'Click Compress PDF and immediately download your reduced PDF file with zero server upload.' }
    ]
  })}</script>
</head>
<body>
  <header class="site-header">
    <div class="container header-inner">
      <a class="brand" href="/">
        <span class="brand-hash" aria-hidden="true">#</span>
        <span>HASHVEX</span>
        <span class="brand-badge">PDF</span>
      </a>
      <nav class="header-nav" aria-label="Primary Navigation">
        <a href="/">All Sizes</a>
        <a href="/compress-scanned-pdf">Scanned PDF</a>
        <a href="/redact-pdf">Redact PDF</a>
        <a href="https://hashvex.tech">More Hashvex tools</a>
      </nav>
    </div>
  </header>

  <main class="container">
    <section class="hero">
      <h1>${escapeHtml(page.h1)}</h1>
      <p class="answer-box">${escapeHtml(page.answerFirst)}</p>
    </section>

    ${toolMount}

    <article class="content-section">
      ${page.bodyHtml}
    </article>

    ${relatedSection}

    ${faqSection}
  </main>

  <footer class="site-footer">
    <div class="container">
      <div class="footer-links">
        <a href="/">Home (Custom Size)</a>
        <a href="/redact-pdf">PDF Redactor</a>
        <a href="/about">About</a>
        <a href="/privacy">Privacy Policy</a>
        <a href="https://hashvex.tech/terms/">Terms of Service</a>
        <a href="/contact">Contact</a>
        <a href="https://hashvex.tech">More Hashvex tools</a>
      </div>
      <p style="margin:0;">100% browser-based PDF compression &amp; redaction. Files never leave your device.</p>
      <div style="border-top:1px solid rgba(148,163,184,0.2);margin-top:14px;padding-top:12px;font-size:12px;">More Free Browser Tools: <a href="https://skewlux.dev/" style="text-decoration:underline;">Skewlux (Input &amp; Display Labs)</a> &bull; <a href="https://syntraforge.me/" style="text-decoration:underline;">SyntraForge (Image, QR, Frame &amp; Audio)</a> &bull; <a href="https://hashvex.tech/" style="text-decoration:underline;">HashVex (Video &amp; Audio Lab)</a></div>
    </div>
  </footer>

  ${showTool ? assets.moduleScripts : ''}
</body>
</html>`;
}

async function run() {
  const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom' });
  try {
    const { PAGES, PAGE_MAP } = await vite.ssrLoadModule('/src/data/pages.ts');
    const assets = extractBuiltAssets();

    const sitemapUrls = [];

    for (const page of PAGES) {
      const outDir = page.slug ? path.join(DIST_DIR, page.slug) : DIST_DIR;
      fs.mkdirSync(outDir, { recursive: true });
      const html = renderHtml(page, PAGE_MAP, assets);
      fs.writeFileSync(path.join(outDir, 'index.html'), html, 'utf8');

      if (!THIN_PRESET_SLUGS.has(page.slug)) {
        const priority = page.slug === '' ? '1.0' : page.kind === 'tool' ? '0.9' : '0.5';
        const changefreq = page.kind === 'info' ? 'monthly' : 'weekly';
        sitemapUrls.push(
          `  <url><loc>${pageUrl(page.slug)}</loc><lastmod>${TODAY}</lastmod><changefreq>${changefreq}</changefreq><priority>${priority}</priority></url>`
        );
      }
    }

    // Mirror built redact-pdf.html -> dist/redact-pdf/index.html for clean URLs
    const builtRedact = path.join(DIST_DIR, 'redact-pdf.html');
    if (fs.existsSync(builtRedact)) {
      const redactDir = path.join(DIST_DIR, 'redact-pdf');
      fs.mkdirSync(redactDir, { recursive: true });
      fs.copyFileSync(builtRedact, path.join(redactDir, 'index.html'));
      sitemapUrls.push(
        `  <url><loc>${DOMAIN}/redact-pdf</loc><lastmod>${TODAY}</lastmod><changefreq>weekly</changefreq><priority>0.9</priority></url>`
      );
    }

    const sitemapXml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${sitemapUrls.join('\n')}\n</urlset>\n`;
    fs.writeFileSync(path.join(DIST_DIR, 'sitemap.xml'), sitemapXml, 'utf8');

    const robotsTxt = `User-agent: *\nAllow: /\nDisallow: /cdn-cgi/\n\nSitemap: ${DOMAIN}/sitemap.xml\n`;
    fs.writeFileSync(path.join(DIST_DIR, 'robots.txt'), robotsTxt, 'utf8');

    fs.writeFileSync(path.join(DIST_DIR, 'ads.txt'), 'google.com, pub-4317028384309274, DIRECT, f08c47fec0942fa0\n', 'utf8');

    const toolPages = PAGES.filter((p) => (p.kind === 'hub' || p.kind === 'tool') && !THIN_PRESET_SLUGS.has(p.slug));
    const llmsTxt = [
      '# Hashvex PDF (pdf.hashvex.tech)',
      '> Free, zero-upload, 100% client-side PDF compressor and redactor built by Mohammad Junaid.',
      '',
      '## PDF Compression & Privacy Tools',
      '- [Offline PDF Redactor & Metadata Scrubber](https://pdf.hashvex.tech/redact-pdf): Permanently black out sensitive text via 2x raster flattening and scrub hidden author metadata locally.',
      ...toolPages.map((p) => `- [${p.h1}](${pageUrl(p.slug)}): ${p.metaDescription}`),
      '',
      '## Ecosystem',
      '- Main Hub: [Hashvex Tech](https://hashvex.tech)',
      '- Related Tools: [Hashvex Video & Audio Lab](https://hashvex.tech), [SyntraForge Media Suite](https://syntraforge.me), [Skewlux Input & Display Lab](https://skewlux.dev)'
    ].join('\n') + '\n';
    fs.writeFileSync(path.join(DIST_DIR, 'llms.txt'), llmsTxt, 'utf8');

    const llmsFullTxt = [
      '# Hashvex PDF - Complete Technical & Tool Reference (pdf.hashvex.tech)',
      '> Privacy-first, zero-server-logging browser PDF compressor and redactor engineered by Mohammad Junaid.',
      '',
      '## Pages & Frequently Asked Questions',
      ...toolPages.flatMap((p) => [
        `### ${p.h1} (${pageUrl(p.slug)})`,
        p.answerFirst,
        ...p.faqs.map((f) => `- **${f.question}** ${f.answer}`),
        ''
      ])
    ].join('\n') + '\n';
    fs.writeFileSync(path.join(DIST_DIR, 'llms-full.txt'), llmsFullTxt, 'utf8');

    console.log(`Built ${PAGES.length} pages + /redact-pdf + pruned sitemap (${sitemapUrls.length} URLs) + ads.txt into ${DIST_DIR}`);
  } finally {
    await vite.close();
  }
}

run();

'use strict';

/**
 * 服务端双语渲染
 *
 * 问题：英文界面是运行时用 JS 切出来的，爬虫抓到的 HTML 里只有中文标题和正文，
 * 所以英文用户在搜索结果里看到的仍是中文。
 *
 * 做法：/en 由服务端直接产出英文 HTML —— head 里的 title/description/og/JSON-LD
 * 全部换成英文，正文按 i18n 字典逐节点翻译。字典只有一份（public/js/i18n.js），
 * 服务端在启动时解析它，避免两处维护。
 */

const fs = require('node:fs');
const path = require('node:path');

const I18N_FILE = path.join(__dirname, '..', 'public', 'js', 'i18n.js');

const normalize = (value) => String(value).replace(/\s+/g, ' ').trim();

/** 从浏览器端字典里取出 EN 映射（单一数据源）。 */
function loadDictionary() {
  const source = fs.readFileSync(I18N_FILE, 'utf8');
  const start = source.indexOf('const EN = {');
  const end = source.indexOf('\n  };', start);
  if (start === -1 || end === -1) return { exact: new Map(), compact: new Map() };

  // 字典是字面量对象，用 Function 求值即可（只读本地文件，不涉及外部输入）
  const literal = source.slice(source.indexOf('{', start), end + 4);
  let dict;
  try {
    dict = new Function(`return (${literal});`)();
  } catch {
    return { exact: new Map(), compact: new Map() };
  }

  const exact = new Map();
  const compact = new Map();
  for (const [zh, en] of Object.entries(dict)) {
    exact.set(normalize(zh), en);
    const key = normalize(zh).replace(/\s+/g, '');
    if (!compact.has(key)) compact.set(key, en);
  }
  return { exact, compact };
}

const dictionary = loadDictionary();

function lookup(text) {
  const key = normalize(text);
  const direct = dictionary.exact.get(key);
  if (direct !== undefined) return direct;
  return dictionary.compact.get(key.replace(/\s+/g, ''));
}

/** 翻译一段纯文本：整段匹配才替换，模拟浏览器端 apply() 的行为。 */
function translateText(text) {
  if (!text || !/[\u4e00-\u9fff]/.test(text)) return text;
  const translated = lookup(text);
  if (translated === undefined) return text;
  const leading = (text.match(/^\s*/) || [''])[0];
  const trailing = (text.match(/\s*$/) || [''])[0];
  return `${leading}${translated}${trailing}`;
}

/** 翻译 HTML：文本节点 + 常见属性。 */
function translateHtml(html) {
  let out = html.replace(/>([^<>]+)</g, (match, text) => {
    const translated = translateText(text);
    return translated === text ? match : `>${translated}<`;
  });

  out = out.replace(/(placeholder|aria-label|title|alt|content|data-label)="([^"]*)"/g, (match, attr, value) => {
    const translated = translateText(value);
    return translated === value ? match : `${attr}="${translated}"`;
  });

  return out;
}

/* ---------------- SEO 文案 ---------------- */

const SERVER = 'https://samehz.onrender.com';

const SEO = {
  zh: {
    lang: 'zh-CN',
    canonical: `${SERVER}/`,
    title: '异地恋一起看电影 | 同频观影 SameHz · 两个人同步播放同一部电影',
    description:
      '异地恋想一起看电影？同频观影（SameHz）是一个免费的网页工具：一个人把视频链接贴进来，另一个人点开就能同步观看，'
      + '播放、暂停、拖动进度实时同步，每 3 秒自动校准。不压缩画质、不上传影片、无需注册。',
    ogTitle: '异地恋一起看电影 | 同频观影 SameHz',
    ogDescription: '一个人贴链接，另一个人点开就能看。进度实时同步，原画质不压缩，免费且无需注册。',
    ogLocale: 'zh_CN',
    ogLocaleAlt: 'en_US',
    siteName: '同频观影 SameHz',
    faq: [
      ['异地恋怎么一起看电影？', '一个人把视频链接贴进放映室，另一个人打开同一条链接即可同步观看；也可以各自打开本地文件。任意一方播放、暂停或拖动进度，另一边都会跟随，每 3 秒自动校准偏差。'],
      ['同频观影需要付费吗？', '免费。所有功能免费使用，无需注册账号，打开网页创建房间就能用。'],
      ['影片会被上传到服务器吗？', '不会。服务器只传递播放状态（第几秒在播放），视频文件留在你自己的设备上，或由浏览器直接从源站加载。'],
      ['支持 B站和 YouTube 吗？', '支持。粘贴 B站或 YouTube 的视频链接，双方会自动载入同一条链接并同步播放。B站免登录链接的清晰度上限为 720p。'],
      ['可以在手机上和对方一起看吗？', '可以。同频观影是网页工具，手机浏览器打开就能用，一台手机一台电脑也可以同步。'],
      ['和屏幕共享有什么不同？', '屏幕共享会把画面压缩后传给对方，画质下降、占用大量带宽。同频观影不传画面，只同步「播到第几秒」，所以两边都是各自的原始画质，也不消耗流量。'],
    ],
  },
  en: {
    lang: 'en',
    canonical: `${SERVER}/en`,
    title: 'Watch a film together online | SameHz — stay in sync, long distance',
    description:
      'SameHz is a free web app for couples apart: one of you pastes a video link, the other just opens it, and playback stays in sync — '
      + 'play, pause and scrub together, corrected every 3 seconds. No screen sharing, no uploads, no compression, no account.',
    ogTitle: 'Watch a film together online | SameHz',
    ogDescription: 'One pastes a link, the other opens it. Playback stays in sync, full quality, free and no sign-up.',
    ogLocale: 'en_US',
    ogLocaleAlt: 'zh_CN',
    siteName: 'SameHz',
    faq: [
      ['How can two people watch a film together when apart?', 'One of you pastes a video link into the room and the other opens the same link, or you each open the same local file. When either person plays, pauses or scrubs, the other screen follows, and any drift is corrected every three seconds.'],
      ['Does SameHz cost anything?', 'It is free. Every feature is available at no cost, there is no account to create, and you can start from the web page right away.'],
      ['Is my video uploaded to a server?', 'No. The server only relays playback state — which second you are at. The video stays on your own device, or is loaded straight from the source site by your browser.'],
      ['Does it work with Bilibili and YouTube?', 'Yes. Paste a Bilibili or YouTube link and the other person loads the same link automatically. Bilibili links top out at 720p without a signed-in account.'],
      ['Can we watch together on our phones?', 'Yes. SameHz runs in a phone browser, and one phone with one laptop works just as well.'],
      ['How is this different from sharing my screen?', 'Screen sharing compresses the picture and sends it across, which costs quality and bandwidth. SameHz never sends the picture — only the playhead — so both of you keep full quality and nothing is streamed twice.'],
    ],
  },
};

function buildFaqJsonLd(copy) {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    '@id': `${copy.canonical}#faq`,
    mainEntity: copy.faq.map(([question, answer]) => ({
      '@type': 'Question',
      name: question,
      acceptedAnswer: { '@type': 'Answer', text: answer },
    })),
  };
}

function buildAppJsonLd(copy, lang) {
  const isEn = lang === 'en';
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebSite',
        '@id': `${SERVER}/#website`,
        url: copy.canonical,
        name: copy.siteName,
        alternateName: isEn ? ['SameHz', 'Tongpin'] : ['同频观影', 'SameHz', 'Tongpin'],
        description: copy.description,
        inLanguage: copy.lang,
      },
      {
        '@type': 'WebApplication',
        '@id': `${SERVER}/#app`,
        name: copy.siteName,
        url: copy.canonical,
        applicationCategory: 'MultimediaApplication',
        operatingSystem: 'Web',
        description: copy.description,
        inLanguage: copy.lang,
        offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
        isAccessibleForFree: true,
        featureList: isEn
          ? [
            'Two people watch the same film in sync',
            'Play, pause and seek together',
            'Automatic correction every 3 seconds',
            'Local video files, Bilibili, YouTube and direct links',
            'Nothing uploaded, nothing compressed',
            'No account needed',
          ]
          : [
            '两个人同步播放同一部电影',
            '播放、暂停、拖动进度实时同步',
            '每 3 秒自动校准偏差',
            '支持本地视频、B站、YouTube 与直链',
            '影片不上传、不压缩',
            '无需注册',
          ],
      },
    ],
  };
}

/** 把中文版 HTML 转成英文版（head 与正文都换）。 */
function toEnglish(html) {
  const copy = SEO.en;
  let out = html;

  out = out.replace('<html lang="zh-CN">', '<html lang="en">');

  /*
   * 按属性名替换 head 文案，不依赖中文原文逐字匹配——
   * 文案随时会改，正则只认标签和属性。
   */
  const setAttr = (pattern, value) => {
    out = out.replace(pattern, (match) => match.replace(/content="[^"]*"/, `content="${value}"`));
  };

  out = out.replace(/<title>[^<]*<\/title>/, `<title>${copy.title}</title>`);
  setAttr(/<meta name="description" content="[^"]*">/, copy.description);
  setAttr(/<meta name="keywords" content="[^"]*">/, 'watch movies together online, sync playback, long distance couple, watch together app, Bilibili sync, YouTube watch party');
  setAttr(/<meta property="og:title" content="[^"]*"/, copy.ogTitle);
  setAttr(/<meta property="og:description" content="[^"]*"/, copy.ogDescription);
  setAttr(/<meta name="twitter:title" content="[^"]*"/, copy.ogTitle);
  setAttr(/<meta name="twitter:description" content="[^"]*"/, copy.ogDescription);
  setAttr(/<meta property="og:locale" content="[^"]*"/, copy.ogLocale);
  setAttr(/<meta property="og:locale:alternate" content="[^"]*"/, copy.ogLocaleAlt);
  setAttr(/<meta property="og:site_name" content="[^"]*"/, copy.siteName);

  out = out.replace(/<link rel="canonical" href="[^"]*">/, `<link rel="canonical" href="${copy.canonical}">`);
  setAttr(/<meta property="og:url" content="[^"]*"/, copy.canonical);
  out = out.replace(/<link rel="alternate" hreflang="en" href="[^"]*">/, `<link rel="alternate" hreflang="en" href="${copy.canonical}">`);

  // 整块 JSON-LD 换成英文
  out = out.replace(
    /<script type="application\/ld\+json">[\s\S]*?<\/script>/,
    () => {
      const app = buildAppJsonLd(copy, 'en');
      const faq = buildFaqJsonLd(copy);
      return `<script type="application/ld+json">\n${JSON.stringify({ '@context': 'https://schema.org', '@graph': app['@graph'] }, null, 2)}\n  </script>\n  <script type="application/ld+json">\n${JSON.stringify(faq, null, 2)}\n  </script>`;
    },
  );

  // 正文按字典翻译
  out = translateHtml(out);
  return out;
}

/** 任何语言的 HTML 都补上正确的 hreflang 对，中文版也指向 /en */
function withAlternates(html) {
  return html
    .split(`<link rel="alternate" hreflang="en" href="${SERVER}/?lang=en">`)
    .join(`<link rel="alternate" hreflang="en" href="${SERVER}/en">`)
    .split(`<link rel="alternate" hreflang="zh-CN" href="${SERVER}/">`)
    .join(`<link rel="alternate" hreflang="zh-CN" href="${SERVER}/">`);
}

module.exports = { SEO, toEnglish, withAlternates, translateHtml, loadDictionary };

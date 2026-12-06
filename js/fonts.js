'use strict';

// Family names and script coverage verified against the Google Fonts OFL metadata.
const FONT_REGISTRY = new Map([
  ["noto-tc","Noto Sans TC","400..700","清晰黑體","zh"],
  ["serif-tc","Noto Serif TC","400..700","典雅襯線","zh"],
  ["huninn","Huninn","400","圓潤字形","zh"],
  ["chiron","Chiron GoRound TC","400..700","圓潤字形","zh"],
  ["wenkai","LXGW WenKai TC","400;700","手寫風格","zh"],
  ["wenkai-mono","LXGW WenKai Mono TC","400;700","等寬字形","zh"],
  ["inter","Inter","400..700","清晰黑體","latin"],
  ["source-sans","Source Sans 3","400..700","清晰黑體","latin"],
  ["noto-sans","Noto Sans","400..700","清晰黑體","latin"],
  ["noto-serif","Noto Serif","400..700","典雅襯線","latin"],
  ["lora","Lora","400..700","典雅襯線","latin"],
  ["noto-jp","Noto Sans JP","400..700","清晰黑體","ja"],
  ["serif-jp","Noto Serif JP","400..700","典雅襯線","ja"],
  ["mplus","M PLUS 1p","400;700","清晰黑體","ja"],
  ["zen-maru","Zen Maru Gothic","400;700","圓潤字形","ja"],
  ["biz","BIZ UDPGothic","400;700","清晰黑體","ja"],
  ["noto-kr","Noto Sans KR","400..700","清晰黑體","ko"],
  ["serif-kr","Noto Serif KR","400..700","典雅襯線","ko"],
  ["nanum","Nanum Gothic","400;700","清晰黑體","ko"],
  ["gowun-dodum","Gowun Dodum","400","圓潤字形","ko"],
  ["gowun-batang","Gowun Batang","400;700","典雅襯線","ko"],
  ["be-vietnam","Be Vietnam Pro","400;700","清晰黑體","vi"],
  ["noto-thai","Noto Sans Thai","400..700","清晰黑體","th"],
  ["sarabun","Sarabun","400;700","清晰黑體","th"],
  ["prompt","Prompt","400;700","清晰黑體","th"],
  ["kanit","Kanit","400;700","清晰黑體","th"],
  ["bai","Bai Jamjuree","400;700","圓潤字形","th"],
  ["brand","Bricolage Grotesque","800","清晰黑體","brand"],
].map(([id, family, weights, style, script]) => [
  id, { id, family, weights, style, script, license: 'OFL-1.1', source: 'Google Fonts' },
]));

const COMMON_LATIN_FONTS = ['inter', 'source-sans', 'noto-sans', 'noto-serif', 'lora'];
const FONT_LANGUAGES = {
  'zh-Hant-TW': { fonts: ['noto-tc', 'serif-tc', 'huninn', 'chiron', 'wenkai', 'wenkai-mono'], sample: '每一次交流，都是新的開始。', fallback: '"PingFang TC", "Microsoft JhengHei", system-ui, sans-serif' },
  en: { fonts: COMMON_LATIN_FONTS, sample: 'Every conversation is a new beginning.' },
  ja: { fonts: ['noto-jp', 'serif-jp', 'mplus', 'zen-maru', 'biz'], sample: '新しい言葉、新しい出会い。', fallback: '"Hiragino Sans", "Yu Gothic", system-ui, sans-serif' },
  ko: { fonts: ['noto-kr', 'serif-kr', 'nanum', 'gowun-dodum', 'gowun-batang'], sample: '새로운 언어, 새로운 만남.', fallback: '"Apple SD Gothic Neo", "Malgun Gothic", system-ui, sans-serif' },
  fr: { fonts: COMMON_LATIN_FONTS, sample: 'Chaque échange ouvre de nouvelles portes.' },
  de: { fonts: COMMON_LATIN_FONTS, sample: 'Jedes Gespräch eröffnet neue Möglichkeiten.' },
  es: { fonts: COMMON_LATIN_FONTS, sample: 'Cada conversación es un nuevo comienzo.' },
  vi: { fonts: ['be-vietnam', ...COMMON_LATIN_FONTS], sample: 'Mỗi cuộc trò chuyện mở ra điều mới.' },
  th: { fonts: ['noto-thai', 'sarabun', 'prompt', 'kanit', 'bai'], sample: 'ทุกบทสนทนาคือการเริ่มต้นใหม่', fallback: 'Tahoma, system-ui, sans-serif' },
  id: { fonts: COMMON_LATIN_FONTS, sample: 'Setiap percakapan adalah awal yang baru.' },
  ru: { fonts: ['noto-sans', 'inter', 'source-sans', 'noto-serif', 'lora'], sample: 'Каждый разговор — новое начало.' },
  it: { fonts: COMMON_LATIN_FONTS, sample: 'Ogni conversazione è un nuovo inizio.' },
};
const FONT_DISPLAY_NAMES = {
  'noto-tc': '思源黑體', 'serif-tc': '思源宋體', huninn: '粉圓體', chiron: '昭源圓體',
  wenkai: '霞鶩文楷', 'wenkai-mono': '等寬文楷',
};
const FONT_PREFERENCES_KEY = 'nc2meetu.languageFonts.v2';
const fontSheets = new Map();
const fontChecks = new Map();

function readFontPreference(key, fallback) {
  try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; }
}

function readFontSettings(key) {
  try { return JSON.parse(readFontPreference(key, '{}')) ?? {}; } catch { return {}; }
}

function fontDisplayName(font) {
  return uiLocale === 'zh-Hant-TW' ? FONT_DISPLAY_NAMES[font.id] ?? font.family : font.family;
}

function createFontPreferences() {
  const preferences = new Map();
  const existing = readFontPreference(FONT_PREFERENCES_KEY, null);
  const saved = readFontSettings(existing === null ? 'nc2meetu.languageFonts' : FONT_PREFERENCES_KEY);
  for (const locale of Object.keys(FONT_LANGUAGES)) {
    const aliases = { 'System UI': 'noto-sans', 'Yu Gothic': 'noto-jp', 'Malgun Gothic': 'noto-kr', Tahoma: 'noto-thai' };
    const previous = aliases[saved[locale]] ?? saved[locale];
    const font = FONT_LANGUAGES[locale].fonts.find(id => id === previous || FONT_REGISTRY.get(id).family === previous);
    if (font) preferences.set(locale, font);
  }
  if (existing === null && !preferences.has(uiLocale)) {
    const legacy = { sans: 'noto-tc', serif: 'serif-tc', rounded: 'huninn', chiron: 'chiron', kai: 'wenkai', 'mono-kai': 'wenkai-mono' };
    const font = legacy[readFontPreference('nc2meetu.uiFont', '')];
    if (FONT_LANGUAGES[uiLocale]?.fonts.includes(font)) preferences.set(uiLocale, font);
  }
  return preferences;
}

const fontPreferences = createFontPreferences();

function saveFontPreferences() {
  try {
    localStorage.setItem(FONT_PREFERENCES_KEY, JSON.stringify(Object.fromEntries(fontPreferences)));
    return true;
  } catch { return false; }
}
saveFontPreferences();

function fontStack(font, locale) {
  const fallback = FONT_LANGUAGES[locale]?.fallback ?? (font.style === '典雅襯線' ? 'Georgia, serif' : 'system-ui, sans-serif');
  const emoji = '"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji"';
  return '"' + font.family + '", ' + fallback.replace(/,\s*(sans-serif|serif)$/, ', ' + emoji + ', $1');
}

function fontStylesheet(font) {
  if (fontSheets.has(font.id)) return fontSheets.get(font.id);
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = 'https://fonts.googleapis.com/css2?family=' + encodeURIComponent(font.family).replace(/%20/g, '+') + ':wght@' + font.weights + '&display=swap';
  const request = new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Font request timed out')), 6500);
    link.addEventListener('load', () => { clearTimeout(timeout); resolve(); }, { once: true });
    link.addEventListener('error', () => { clearTimeout(timeout); reject(new Error('Font stylesheet failed')); }, { once: true });
    document.head.append(link);
  }).catch(error => {
    fontSheets.delete(font.id);
    link.remove();
    throw error;
  });
  fontSheets.set(font.id, request);
  return request;
}

function loadReadingFont(font, locale) {
  const key = font.id + ':' + locale;
  if (fontChecks.has(key)) return fontChecks.get(key);
  let timeout;
  const request = fontStylesheet(font).then(() => Promise.race([
    document.fonts.load('400 16px "' + font.family + '"', FONT_LANGUAGES[locale]?.sample ?? 'NC2meetU'),
    new Promise((_, reject) => { timeout = setTimeout(() => reject(new Error('Font failed to load')), 6500); }),
  ])).then(faces => {
    if (!faces.length) throw new Error('Font face unavailable');
    return font;
  }).catch(error => {
    fontChecks.delete(key);
    throw error;
  }).finally(() => clearTimeout(timeout));
  fontChecks.set(key, request);
  return request;
}

const appliedFonts = new Map();

function useLanguageFont(locale, font) {
  if (appliedFonts.get(locale) === font.id) return;
  appliedFonts.set(locale, font.id);
  document.documentElement.style.setProperty('--language-font-' + locale.toLowerCase(), fontStack(font, locale));
}

function resolveReadingFont(locale) {
  const language = FONT_LANGUAGES[locale];
  if (!language) return Promise.resolve(false);
  const wanted = fontPreferences.get(locale) ?? language.fonts[0];
  if (appliedFonts.get(locale) === wanted) return Promise.resolve(true);
  const preferred = FONT_REGISTRY.get(wanted);
  const fallback = FONT_REGISTRY.get(language.fonts[0]);
  return loadReadingFont(preferred, locale).then(font => {
    if ((fontPreferences.get(locale) ?? language.fonts[0]) === wanted) useLanguageFont(locale, font);
    return true;
  }).catch(() => {
    if (preferred !== fallback && !appliedFonts.has(locale)) {
      loadReadingFont(fallback, locale).then(font => {
        if (!appliedFonts.has(locale)) useLanguageFont(locale, font);
      }).catch(() => {});
    }
    return false;
  });
}

function resetLanguageFont(locale) {
  appliedFonts.delete(locale);
  document.documentElement.style.removeProperty('--language-font-' + locale.toLowerCase());
  return resolveReadingFont(locale);
}

function prepareChatFont(script) {
  const locale = { ja: 'ja', ko: 'ko', vi: 'vi', th: 'th', ru: 'ru' }[script];
  if (locale) resolveReadingFont(locale);
}

function applyInterfaceTypography() {
  document.documentElement.style.setProperty('--reading-platform', FONT_LANGUAGES[uiLocale].fallback ?? 'system-ui, sans-serif');
  resolveReadingFont(uiLocale);
}
document.addEventListener('ui-locale-changed', applyInterfaceTypography);
applyInterfaceTypography();
fontStylesheet(FONT_REGISTRY.get('brand')).catch(() => {});

'use strict';

// Registry seeds: ID, English name, Traditional Chinese name, primary, secondary, tertiary, container, page.
const EDITORIAL_THEME_GROUPS = [
  [
    ["peach-oolong","Peach Oolong","蜜桃烏龍","#92553B","#D19A6A","#627D69","#F1DCC5","#FAF5EE"],
    ["parisian-rose-tea","Parisian Rose Tea","巴黎玫瑰茶","#784B69","#CF9BA8","#78865D","#ECD9E4","#FCF5F8"],
    ["florentine-sunset","Florentine Sunset","夕照佛羅倫斯","#A24D38","#D89069","#367E7D","#F1D3C2","#FBF4E9"],
    ["apricot-creme","Apricot Crème","杏桃奶霜","#966046","#E0AD88","#8D7EA8","#F0DAC8","#FFF8F0"],
    ["chestnut-mont-blanc","Chestnut Mont Blanc","栗子蒙布朗","#72513F","#C3A07F","#828B62","#E9DDC9","#FAF6EF"],
    ["raspberry-champagne","Raspberry Champagne","覆盆子香檳","#963F5D","#CA8196","#A98E58","#F2DADF","#FFF9F1"],
    ["orange-blossom-honey","Orange Blossom Honey","橙花蜂蜜","#96602E","#D7A94E","#648574","#F1E4C4","#FFFAEF"],
    ["cinnamon-rosewood","Cinnamon Rosewood","肉桂與玫瑰木","#79493C","#B87872","#8C7970","#EAD5CE","#FAF4F0"],
    ["fig-preserve","Fig Preserve","無花果果醬","#79445C","#B38A9F","#B38A55","#EBDBE4","#FAF4F6"],
    ["caramel-vanilla","Caramel Vanilla","焦糖與香草","#865A35","#C89D68","#8B9B82","#EFE1CB","#FFFAF0"],
  ],
  [
    ["moonlit-hydrangea","Moonlit Hydrangea","月光繡球","#526A96","#999BCB","#7BABB7","#E0E5F4","#F5F7FC"],
    ["nordic-lakeside","Nordic Lakeside","北歐湖畔","#315D70","#79A2B2","#84A68B","#D8E8E9","#F1F7F7"],
    ["mint-sorbet","Mint Sorbet","薄荷冰沙","#337366","#8AC1B1","#80A9CC","#DDF1E7","#F3FBF7"],
    ["blueberry-yogurt","Blueberry Yogurt","藍莓優格","#51518C","#A3A3D0","#C0A0BD","#E6E3F4","#F8F6FC"],
    ["wisteria-rain","Wisteria Rain","雨後紫藤","#6A588B","#AE9AC9","#739BBA","#E6DFEF","#F7F5FB"],
    ["celadon-glaze","Celadon Glaze","青瓷微光","#476F68","#8EB5A7","#A7B9C6","#E0ECE7","#F5F8F5"],
    ["aurora-coast","Aurora Coast","極光海岸","#315F77","#79B2B3","#A68BC5","#DCECEF","#F1F7FA"],
    ["glacial-iris","Glacial Iris","冰川鳶尾","#56618E","#A2B4D9","#9C8FBD","#E0E8F5","#F5F7FC"],
    ["sea-salt-sage","Sea Salt Sage","海鹽鼠尾草","#50756C","#9CB8AB","#819CB2","#DFEBE6","#F4F8F5"],
    ["morning-lily","Morning Lily","晨霧鈴蘭","#53758C","#A8C4D4","#9AB6A1","#E2EDF2","#F6FAFC"],
  ],
  [
    ["violet-reverie","Violet Reverie","紫羅蘭遐想","#79649A","#527A70","#A66B49","#D9CDEB","#F7F5FA"],
    ["mediterranean-postcard","Mediterranean Postcard","地中海明信片","#365E89","#C1744E","#A58A48","#DBE7EF","#FCF7ED"],
    ["cherry-pistachio","Cherry Pistachio","櫻桃與開心果","#963F56","#82995B","#CA9C72","#EAD7DF","#FAF7EF"],
    ["iris-lemon-tart","Iris Lemon Tart","鳶尾與檸檬塔","#5F4B98","#D3B852","#68938A","#E6E0F3","#FCF9EF"],
    ["coral-denim","Coral Denim","珊瑚與牛仔藍","#435F86","#CA806F","#A6A070","#DFE8F3","#FCF5F0"],
    ["pomegranate-peacock","Pomegranate Peacock","石榴與孔雀藍","#973F4F","#317780","#BBA067","#EFDCE1","#F7F8F3"],
    ["lavender-soda","Lavender Soda","薰衣草與橘子汽水","#70599E","#D38B52","#83A99C","#E9E0F4","#FCF7F0"],
    ["emerald-champagne","Emerald Champagne","祖母綠與香檳","#326B58","#B89A61","#AA7589","#DAE9DF","#FAF6EB"],
    ["berry-sea-glass","Berry Sea Glass","莓果與海玻璃","#854A7A","#6BAA9F","#C6A471","#EADDEB","#F4F9F6"],
    ["memphis-afternoon","Memphis Afternoon","孟菲斯午後","#574C8B","#CD897B","#80A79C","#E5DFF1","#FCF7F3"],
  ],
  [
    ["pearl-mauve","Pearl Mauve","珍珠與霧紫","#63576D","#ADA0B9","#8C9C92","#E8E1EB","#FAF8FA"],
    ["cream-ink","Cream Ink","奶油與墨藍","#35465C","#B2A28A","#899FAF","#EAE6DD","#FCFAF5"],
    ["linen-olive","Linen Olive","亞麻與橄欖","#626D4F","#B6AF96","#9A7A73","#E5E5D8","#F8F7F0"],
    ["graphite-ginkgo","Graphite Ginkgo","石墨與銀杏","#414A50","#A8AFB0","#BBA259","#E6E9E7","#F7F8F6"],
    ["dusty-rose-smoke","Dusty Rose Smoke","灰玫瑰與煙紫","#674C5E","#BB969E","#74758F","#E9DCE5","#FBF4F5"],
    ["porcelain-mist","Porcelain Mist","陶瓷與海霧","#50646B","#ADC0C1","#B7A78F","#E5EBEB","#F8FAF8"],
    ["coffee-manuscript","Coffee Manuscript","咖啡與舊紙","#604E43","#B39B83","#929B81","#E9DFD2","#FAF7F0"],
    ["silver-sage","Silver Sage","銀灰與鼠尾草","#4F6259","#ACB5AE","#9B9CB5","#E3E9E4","#F6F8F6"],
    ["ink-moonlight","Ink Moonlight","墨色與月白","#363D4E","#9DA6BD","#A69BB1","#E3E7EF","#F7F8FB"],
    ["champagne-haze","Champagne Haze","香檳與霧藍","#6B6257","#C0AE8F","#8EA5B5","#ECE6DC","#FCFAF5"],
  ],
];

const EDITORIAL_THEMES = EDITORIAL_THEME_GROUPS.flat();
const EDITORIAL_THEME_NAMES = new Map(EDITORIAL_THEMES.map(([, en, zh]) => [en, zh]));

const editorialThemeStyle = document.createElement('style');
editorialThemeStyle.textContent = EDITORIAL_THEME_GROUPS.flatMap((themes, group) =>
  themes.map(([id, , , primary, secondary, tertiary, surface, page]) => `
[data-theme="${id}"] {
  --primary: ${primary};
  --primary-dark: color-mix(in srgb, ${primary} 78%, black);
  --primary-soft: ${surface};
  --accent: color-mix(in srgb, ${tertiary} 64%, var(--text));
  --bg: ${page};
  --theme-glow: ${secondary};
  --theme-secondary: color-mix(in oklab, ${secondary} ${[32,37,42,27][group]}%, ${page});
  --theme-spark: ${tertiary};
  --theme-pearl: ${page};
  --theme-surface: color-mix(in srgb, ${surface} 42%, white);
  --theme-outline: color-mix(in srgb, ${primary} 17%, ${page});
  --theme-detail: color-mix(in srgb, ${secondary} 45%, ${surface});
  --home-background: radial-gradient(ellipse at ${['96% 15%','97% 92%','90% 4%','98% 55%'][group]}, ${tertiary}, transparent 58%),
    linear-gradient(${[118,145,105,154][group]}deg, ${page} 8%, ${surface} 52%, ${secondary});
  --search-panel-art: radial-gradient(ellipse at ${['88% 12%','98% 95%','90% 25%','100% 50%'][group]}, var(--search-note), transparent 58%),
    linear-gradient(${[112,135,105,150][group]}deg, var(--search-paper), var(--search-base), var(--search-accent));
}`)).join('\n');
document.head.append(editorialThemeStyle);

// A palette can belong to every prominent hue it contains. These classes are independent of the four gallery groups.
const THEME_HUE_MEMBERS = {
  red: 'ruby terracotta cranberry-gold watermelon-peach crimson-lilac vermilion-sand burgundy-celadon cherry violet-cherry bone-burgundy black-garnet florentine-sunset raspberry-champagne cherry-pistachio pomegranate-peacock',
  orange: 'peach apricot papaya-pink coral cinnamon tangerine-sky marigold terracotta vermilion-sand watermelon-peach ultramarine-orange coral-violet peach-oolong florentine-sunset apricot-creme orange-blossom-honey mediterranean-postcard coral-denim lavender-soda memphis-afternoon',
  yellow: 'lemon honey marigold saffron-mahogany cranberry-gold cobalt-butter grape-acid-yellow rose-vanilla lime caramel-vanilla orange-blossom-honey iris-lemon-tart graphite-ginkgo parisian-rose-tea raspberry-champagne fig-preserve mediterranean-postcard pomegranate-peacock emerald-champagne berry-sea-glass champagne-haze',
  green: 'lime pistachio mint-lavender mint forest matcha jade olive moss emerald-aquamarine teal-chartreuse magenta-lime burgundy-celadon ink-emerald peach-oolong parisian-rose-tea chestnut-mont-blanc orange-blossom-honey caramel-vanilla nordic-lakeside mint-sorbet celadon-glaze sea-salt-sage morning-lily violet-reverie cherry-pistachio iris-lemon-tart emerald-champagne berry-sea-glass memphis-afternoon pearl-mauve linen-olive silver-sage coffee-manuscript',
  cyan: 'aqua marine peacock teal-chartreuse glacier petrol-orchid fuchsia-cyan emerald-aquamarine oyster-teal florentine-sunset moonlit-hydrangea nordic-lakeside aurora-coast pomegranate-peacock berry-sea-glass',
  blue: 'sky classic twilight slate indigo indigo-silver royal-blue-silver cobalt-butter ultramarine-orange tangerine-sky lilac-ice petrol-orchid marine moonlit-hydrangea nordic-lakeside mint-sorbet blueberry-yogurt wisteria-rain celadon-glaze aurora-coast glacial-iris sea-salt-sage morning-lily mediterranean-postcard coral-denim pomegranate-peacock cream-ink porcelain-mist ink-moonlight champagne-haze',
  purple: 'lilac-ice lavender plum berry coral-violet iris grape-acid-yellow violet-cherry crimson-lilac mint-lavender petrol-orchid fig stage latte-plum ash-violet espresso-mauve charcoal-amethyst twilight indigo parisian-rose-tea apricot-creme fig-preserve moonlit-hydrangea blueberry-yogurt wisteria-rain aurora-coast glacial-iris violet-reverie iris-lemon-tart lavender-soda berry-sea-glass memphis-afternoon pearl-mauve dusty-rose-smoke ink-moonlight silver-sage',
  pink: 'rosewood sakura rose-vanilla fig stage raspberry-cream magenta-lime hotpink fuchsia-cyan cherry watermelon-peach papaya-pink pearl-rose ink-rose crimson-lilac parisian-rose-tea raspberry-champagne cinnamon-rosewood fig-preserve blueberry-yogurt cherry-pistachio coral-denim emerald-champagne dusty-rose-smoke memphis-afternoon',
  brown: 'cinnamon terracotta taupe cocoa latte-plum espresso-mauve oat saffron-mahogany honey peach-oolong florentine-sunset apricot-creme chestnut-mont-blanc orange-blossom-honey cinnamon-rosewood caramel-vanilla violet-reverie mediterranean-postcard linen-olive coffee-manuscript cream-ink champagne-haze',
  gray: 'slate silver stone graphite taupe mono charcoal-amethyst ash-violet indigo-silver royal-blue-silver graphite-ginkgo dusty-rose-smoke porcelain-mist silver-sage pearl-mauve ink-moonlight champagne-haze',
  white: 'porcelain pearl pearl-rose oat oyster-teal stone bone-burgundy mono rose-vanilla raspberry-cream lilac-ice apricot-creme cream-ink coffee-manuscript ink-moonlight champagne-haze porcelain-mist',
  black: 'mono ink-emerald graphite ink-rose charcoal-amethyst onyx black-garnet ink-moonlight',
};

const THEME_HUES = new Map();
for (const [hue, members] of Object.entries(THEME_HUE_MEMBERS)) {
  for (const id of members.split(' ')) {
    const hues = THEME_HUES.get(id) ?? [];
    hues.push(hue);
    THEME_HUES.set(id, hues);
  }
}

const THEME_COLOR_TERMS = {
  red: '紅色 紅 red crimson scarlet 赤 빨강 rouge rot rojo đỏ แดง merah красный rosso',
  orange: '橙色 橘色 橙 橘 orange オレンジ 주황 orange naranja cam ส้ม jingga оранжевый arancione',
  yellow: '黃色 黃 金色 gold yellow 黄色 노랑 jaune gelb amarillo vàng เหลือง kuning жёлтый giallo',
  green: '綠色 綠 green 緑 초록 vert grün verde xanh-lá เขียว hijau зелёный verde',
  cyan: '青色 青 水青 藍綠 cyan teal turquoise シアン 청록 türkis turquesa xanh-ngọc ฟ้าอมเขียว toska бирюзовый turchese',
  blue: '藍色 藍 blue 青色 파랑 bleu blau azul xanh-dương น้ำเงิน biru синий blu',
  purple: '紫色 紫 purple violet lilac 紫色 보라 violet lila morado tím ม่วง ungu фиолетовый viola',
  pink: '粉紅色 粉色 粉紅 粉 pink ピンク 분홍 rose rosa hồng ชมพู merah-muda розовый rosa',
  brown: '棕色 褐色 咖啡色 棕 褐 brown 茶色 갈색 brun braun marrón nâu น้ำตาล cokelat коричневый marrone',
  gray: '灰色 銀色 灰 銀 gray grey silver 灰色 회색 gris grau gris xám เทา abu-abu серый grigio',
  white: '白色 白 米色 奶油色 white cream ivory 白色 하양 blanc weiß blanco trắng ขาว putih белый bianco',
  black: '黑色 黑 墨色 black 黒 검정 noir schwarz negro đen ดำ hitam чёрный nero',
};
'use strict';

/** Run after the app loads, or call from the browser regression fixture. */
function auditThemeTokens(groups = THEME_GROUPS) {
  const themes = groups.flatMap(([, entries]) => entries);
  const root = document.documentElement;
  const original = root.dataset.theme;
  const host = document.createElement('div');
  host.style.cssText = 'position:absolute;inset-inline-start:-10000px';
  const preview = document.createElement('div');
  const live = document.createElement('div');
  live.className = 'home-hub';
  host.append(preview, live);
  document.body.append(host);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const issues = [];
  const minimum = {};
  const required = ['--bg', '--theme-surface', '--card', '--role-primary', '--role-secondary', '--role-tertiary',
    '--role-primary-container', '--role-secondary-container', '--role-tertiary-container', '--role-attention',
    '--on-role-primary', '--on-role-container', '--role-focus', '--text-secondary', '--field-border',
    '--selected-bg', '--hover-bg', '--disabled-bg', '--divider', '--ok-soft', '--warn-soft', '--bad-soft'];
  const pairs = [
    ['button', '--on-role-primary', '--role-primary', 4.5],
    ['hover button', '--on-role-primary', '--action-hover', 4.5],
    ['page text', '--on-role-container', '--bg', 4.5],
    ['sidebar text', '--text-secondary', '--theme-surface', 4.5],
    ['task text', '--text-secondary', '--role-attention', 4.5],
    ['exchange text', '--text-secondary', '--role-secondary-container', 4.5],
    ['discovery text', '--on-role-container', '--role-tertiary-container', 4.5],
    ['selected text', '--on-role-container', '--role-primary-container', 4.5],
    ['focus', '--role-focus', '--bg', 3],
    ['selected outline', '--role-focus', '--role-primary-container', 3],
    ['field outline', '--field-border', '--card', 3],
    ['success', '--status-success', '--ok-soft', 4.5],
    ['warning', '--status-warning', '--warn-soft', 4.5],
    ['danger', '--status-danger', '--bad-soft', 4.5],
    ['information', '--status-info', '--status-info-soft', 4.5],
  ];
  const color = (element, token) => {
    element.style.backgroundColor = `var(${token})`;
    const value = getComputedStyle(element).backgroundColor;
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = value;
    ctx.fillRect(0, 0, 1, 1);
    return [...ctx.getImageData(0, 0, 1, 1).data];
  };
  const luminance = rgb => rgb.slice(0, 3).map(channel => {
    const s = channel / 255;
    return s <= .04045 ? s / 12.92 : ((s + .055) / 1.055) ** 2.4;
  }).reduce((sum, channel, index) => sum + channel * [.2126, .7152, .0722][index], 0);
  const ids = new Set();
  const signatures = new Set();
  const homeSignatures = new Set();
  try {
    for (const [id] of themes) {
      if (ids.has(id)) issues.push(`${id}: duplicate ID`);
      ids.add(id);
      root.dataset.theme = preview.dataset.theme = id;
      const signature = ['--primary', '--theme-secondary', '--theme-spark', '--bg'].map(token => color(live, token).join(',')).join('|');
      if (signatures.has(signature)) issues.push(`${id}: duplicate palette`);
      signatures.add(signature);
      for (const token of required) {
        const actual = color(live, token);
        const sample = color(preview, token);
        if (actual[3] !== 255 || sample[3] !== 255) issues.push(`${id}: invalid ${token}`);
        if (String(actual) !== String(sample)) issues.push(`${id}: preview differs for ${token}`);
      }
      preview.style.backgroundImage = live.style.backgroundImage = 'var(--search-panel-art)';
      if (getComputedStyle(live).backgroundImage === 'none' ||
        getComputedStyle(live).backgroundImage !== getComputedStyle(preview).backgroundImage) issues.push(`${id}: search preview mismatch`);
      // Transparent layers reveal other stops; a per-channel minimum bounds the tested light surfaces.
      const stops = ['paper', 'base', 'edge', 'accent', 'note', 'inkwash'].map(stop => color(live, '--search-' + stop));
      const darkest = [0, 1, 2].map(index => Math.min(...stops.map(stop => stop[index])));
      const searchRatio = (luminance(darkest) + .05) / (luminance(color(live, '--text-secondary')) + .05);
      minimum['search gradient text'] = Math.min(minimum['search gradient text'] ?? Infinity, searchRatio);
      if (searchRatio < 4.5) issues.push(`${id}: search gradient text ${searchRatio.toFixed(2)} < 4.5`);
      const homeStops = ['paper', 'task-tone', 'task-light', 'exchange-tone', 'exchange-light',
        'partner-tone', 'partner-light', 'discovery-tone', 'discovery-light'].map(stop => color(live, '--home-' + stop));
      if (homeStops.some(stop => stop[3] !== 255)) issues.push(`${id}: invalid home color`);
      const heroArt = getComputedStyle(live).getPropertyValue('--home-background').trim();
      const homeSignature = heroArt + homeStops.map(stop => stop.join(',')).join('|');
      if (!heroArt || homeSignatures.has(homeSignature)) issues.push(`${id}: missing or duplicate home palette`);
      homeSignatures.add(homeSignature);
      const homeDarkest = [0, 1, 2].map(index => Math.min(...homeStops.map(stop => stop[index])));
      for (const [label, foreground, background] of [
        ['home section text', '--home-heading-ink', homeDarkest],
        ['home section supporting text', '--text-secondary', homeDarkest],
        ['home section links', '--home-link-ink', homeDarkest],
        // The welcome overlay stays above 61% white even at its most transparent stop.
        ['home welcome text', '--home-heading-ink', [158, 158, 158]],
      ]) {
        const ratio = (luminance(background) + .05) / (luminance(color(live, foreground)) + .05);
        minimum[label] = Math.min(minimum[label] ?? Infinity, ratio);
        if (ratio < 4.5) issues.push(`${id}: ${label} ${ratio.toFixed(2)} < 4.5`);
      }
      for (const [label, foreground, background, threshold] of pairs) {
        const a = luminance(color(live, foreground)), b = luminance(color(live, background));
        const ratio = (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
        minimum[label] = Math.min(minimum[label] ?? Infinity, ratio);
        if (ratio < threshold) issues.push(`${id}: ${label} ${ratio.toFixed(2)} < ${threshold}`);
      }
    }
  } finally {
    root.dataset.theme = original;
    host.remove();
  }
  return { themes: themes.length, groups: groups.map(([, entries]) => entries.length), minimum, issues };
}

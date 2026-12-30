// Zero-flash persisted theme and density bootstrap (strict CSP script-src 'self').
// Auto-detects prefers-color-scheme: light -> daylight-paper on first visit (zero saved preference).
(() => {
  try {
    const validThemes = {
      'signal-oled': true,
      'daylight-paper': true,
      'lab-ice': true,
      'swiss-mono': true,
    };
    const savedTheme = window.localStorage.getItem('boobyte_pulse_theme');
    const prefersLight =
      typeof window.matchMedia === 'function' && window.matchMedia('(prefers-color-scheme: light)').matches;
    const defaultTheme = prefersLight ? 'daylight-paper' : 'signal-oled';
    document.documentElement.dataset.theme = validThemes[savedTheme] ? savedTheme : defaultTheme;
    const savedDensity = window.localStorage.getItem('boobyte_pulse_density');
    document.documentElement.dataset.density = savedDensity === 'dense' ? 'dense' : 'normal';
  } catch {
    document.documentElement.dataset.theme = 'signal-oled';
  }
})();

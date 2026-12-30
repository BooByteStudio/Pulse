// Zero-flash persisted theme and density bootstrap (strict CSP script-src 'self').
(() => {
  try {
    const validThemes = {
      'signal-oled': true,
      'daylight-paper': true,
      'lab-ice': true,
      'swiss-mono': true,
    };
    const savedTheme = window.localStorage.getItem('boobyte_pulse_theme');
    document.documentElement.dataset.theme = validThemes[savedTheme] ? savedTheme : 'signal-oled';
    const savedDensity = window.localStorage.getItem('boobyte_pulse_density');
    document.documentElement.dataset.density = savedDensity === 'dense' ? 'dense' : 'normal';
  } catch {
    document.documentElement.dataset.theme = 'signal-oled';
  }
})();

// Inlined into app.html <head> by src/hooks.server.ts and run before first
// paint, so a reload doesn't flash the wrong colour scheme or the default
// theme colours. Reads the 'colorScheme' and 'theme.vars' keys written by
// theme.svelte.ts, and the <html> data-default-color-scheme attribute written
// by src/hooks.server.ts. Plain ES5 on purpose: it runs outside the bundle. Any failure leaves the
// server-rendered page as it is.
;(function () {
  try {
    var html = document.documentElement
    var scheme = null
    try {
      scheme = localStorage.getItem('colorScheme')
    } catch (_storageError) {
      // Storage blocked: fall through to the instance default below.
    }
    // First visit: fall back to the instance default hooks.server.ts stamps.
    if (scheme !== 'system' && scheme !== 'light' && scheme !== 'dark') {
      scheme = html.getAttribute('data-default-color-scheme')
    }
    if (scheme === 'system') {
      scheme = window.matchMedia('(prefers-color-scheme: dark)').matches
        ? 'dark'
        : 'light'
    }
    // No stored or default scheme: keep the class the server rendered.
    if (scheme === 'dark') html.classList.add('dark')
    else if (scheme === 'light') html.classList.remove('dark')

    // Presets are shipped, not stored. A default selection must use the
    // server's current palette rather than a stale cache from an older release.
    var data = JSON.parse(localStorage.getItem('theme.data') || 'null')
    var id = data && data.currentTheme
    var themes = data && data.themes
    var presetIds = [-11, -10, -1, -2, -3, -4]
    var validSelection = false
    if (
      Object.prototype.toString.call(themes) === '[object Array]' &&
      typeof id === 'number' &&
      Math.floor(id) === id &&
      Math.abs(id) <= 9007199254740991
    ) {
      validSelection = presetIds.indexOf(id) !== -1
      for (var i = 0; id > 0 && !validSelection && i < themes.length; i++) {
        var theme = themes[i]
        validSelection =
          !!theme &&
          typeof theme === 'object' &&
          theme.id === id &&
          typeof theme.name === 'string' &&
          !!theme.colors &&
          typeof theme.colors === 'object'
      }
    }
    var vars = localStorage.getItem('theme.vars')
    var varsShape =
      /^(\s*--color-[a-z]+-[a-z0-9]+:rgb\(\d{1,3} \d{1,3} \d{1,3}\);)+\s*$/
    if (validSelection && vars && varsShape.test(vars))
      html.setAttribute('style', vars)
    if (validSelection && id === -11) html.setAttribute('data-grain', '')
    else html.removeAttribute('data-grain')
  } catch (_error) {
    // Storage blocked or malformed: keep the server-rendered default.
  }
})()

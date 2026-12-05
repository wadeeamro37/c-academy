// Runs before first paint (non-module) to avoid a flash of the wrong theme.
(function () {
    var theme = null;
    try {
        theme = window.localStorage.getItem('cppacademy.theme');
    } catch (e) {
        theme = null;
    }
    if (theme !== 'light' && theme !== 'dark') {
        theme = window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
    }
    document.documentElement.setAttribute('data-theme', theme);
})();

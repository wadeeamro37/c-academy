// Hash router + header navigation (mobile menu, active link, section scrolling).

const ROUTE_LINKS = {
    home: '#/',
    path: '#/path',
    lesson: '#/path',
    test: '#/challenges',
    challenges: '#/challenges',
    ai: '#/ai',
    playground: '#/playground',
    about: '#/about',
};

export function parseRoute() {
    const raw = (location.hash || '').replace(/^#/, '');
    const parts = raw.split('?')[0].split('/').filter(Boolean).map((p) => {
        try {
            return decodeURIComponent(p);
        } catch {
            return p;
        }
    });
    if (!parts.length) return { name: 'home' };
    const [a, b] = parts;
    if (a === 'path') return { name: 'path' };
    if (a === 'challenges') return { name: 'challenges' };
    if (a === 'ai') return { name: 'ai' };
    if (a === 'playground') return { name: 'playground' };
    if (a === 'about') return { name: 'about' };
    if (a === 'lesson' && b) return { name: 'lesson', id: b };
    if (a === 'test' && b) return { name: 'test', id: b };
    return { name: 'notfound' };
}

export function initNavigation(onRoute) {
    const toggle = document.getElementById('menu-toggle');
    const menu = document.getElementById('nav-links');

    function closeMenu({ restoreFocus = false } = {}) {
        if (!menu) return;
        menu.classList.remove('is-open');
        toggle?.setAttribute('aria-expanded', 'false');
        toggle?.setAttribute('aria-label', 'فتح القائمة');
        if (restoreFocus) toggle?.focus();
    }

    function openMenu() {
        menu.classList.add('is-open');
        toggle.setAttribute('aria-expanded', 'true');
        toggle.setAttribute('aria-label', 'إغلاق القائمة');
        menu.querySelector('a')?.focus();
    }

    toggle?.addEventListener('click', () => (menu.classList.contains('is-open') ? closeMenu() : openMenu()));
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && menu?.classList.contains('is-open')) closeMenu({ restoreFocus: true });
    });
    document.addEventListener('click', (e) => {
        if (menu?.classList.contains('is-open') && !menu.contains(e.target) && !toggle.contains(e.target)) closeMenu();
        const sc = e.target.closest('[data-scroll]');
        if (sc) {
            e.preventDefault();
            scrollToSection(sc.dataset.scroll);
            closeMenu();
        }
    });
    menu?.addEventListener('click', (e) => {
        if (e.target.closest('a')) closeMenu();
    });
    window.addEventListener('resize', () => {
        if (window.innerWidth > 860) closeMenu();
    });

    window.addEventListener('hashchange', () => run());

    function run() {
        const route = parseRoute();
        closeMenu();
        const target = ROUTE_LINKS[route.name];
        document.querySelectorAll('[data-nav]').forEach((a) => {
            const on = a.getAttribute('href') === target;
            if (on) a.setAttribute('aria-current', 'page');
            else a.removeAttribute('aria-current');
        });
        onRoute(route);
    }
    return { run, closeMenu };
}

export function scrollToSection(id) {
    const go = () => {
        const el = document.getElementById(id);
        if (!el) return;
        el.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
        el.setAttribute('tabindex', '-1');
        el.focus({ preventScroll: true });
    };
    if (parseRoute().name !== 'home') {
        location.hash = '#/';
        setTimeout(go, 120);
    } else {
        go();
    }
}

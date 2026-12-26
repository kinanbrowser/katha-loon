// Paints the splash in the right theme before the app module loads (main passes ?t=dark from the saved preference).
document.documentElement.dataset.theme = new URLSearchParams(location.search).get('t') === 'dark' ? 'dark' : 'light';

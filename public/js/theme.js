// Runs before the first paint, so a dark page never flashes light.
document.documentElement.dataset.theme = localStorage.getItem('theme') === 'dark' ? 'dark' : 'light';

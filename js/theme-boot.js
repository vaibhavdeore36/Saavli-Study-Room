// Runs before first paint (loaded synchronously from <head>) so dark mode never flashes.
try {
  var t = localStorage.getItem('saavli.theme') || 'system';
  if (t === 'dark' || (t === 'system' && matchMedia('(prefers-color-scheme: dark)').matches)) document.documentElement.classList.add('dark');
  if (localStorage.getItem('saavli.privacy') === '1') document.documentElement.classList.add('privacy');
} catch (e) { /* storage blocked: fall back to light */ }

// Set the theme before styles load to avoid a light flash during dark starts.
(() => {
  const key = 'turnkeep-theme';
  const system = window.matchMedia('(prefers-color-scheme: dark)');
  const root = document.documentElement;
  let preference;
  try { preference = localStorage.getItem(key); } catch {}
  function apply() {
    const dark = preference === 'dark' || (preference !== 'light' && system.matches);
    root.dataset.theme = dark ? 'dark' : 'light';
    document.querySelector('meta[name="theme-color"]').content = dark ? '#191719' : '#f8f4e9';
    const button = document.getElementById('theme');
    if (button) {
      button.title = dark ? 'Switch to light theme' : 'Switch to dark theme';
      button.setAttribute('aria-label',button.title);
    }
  }
  apply();
  system.addEventListener('change',apply);
  window.addEventListener('storage',event=>{
    if (event.key===key || event.key===null) {
      preference=event.newValue;
      apply();
    }
  });
  document.addEventListener('DOMContentLoaded',()=>{
    apply();
    document.getElementById('theme').addEventListener('click',()=>{
      preference = root.dataset.theme === 'dark' ? 'light' : 'dark';
      apply();
      try { localStorage.setItem(key,preference); }
      catch { document.getElementById('live').textContent = 'Theme changed for this visit. Browser storage is unavailable.'; }
    });
  });
})();

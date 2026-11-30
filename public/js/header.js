function renderHeader() {
  return `<nav class="site-nav">
    <a href="/" class="logo">QCU<span>Events</span></a>
    <nav>
      <a href="/pages/events.html">Browse Events</a>
      <a href="/pages/calendar.html">My Calendar</a>
      <span id="nav-auth" style="display:flex;align-items:center;gap:2px;"></span>
    </nav>
  </nav>`;
}
document.addEventListener('DOMContentLoaded', () => {
  const p = document.getElementById('header-placeholder');
  if (p) p.outerHTML = renderHeader();
});

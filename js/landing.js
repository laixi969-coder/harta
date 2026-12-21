const intro = document.getElementById('intro');
const login = document.getElementById('login');
const menu = document.querySelector('.menu-toggle');
const header = document.querySelector('.site-header');
const narrow = matchMedia('(max-width: 760px)');
function setMenu(open) {
  menu.setAttribute('aria-expanded',String(open));
  header.classList.toggle('menu-open',open);
}
menu.hidden = false;
menu.addEventListener('click', event => {
  const opening = !header.classList.contains('menu-open');
  setMenu(opening);
  if (opening && event.detail === 0) header.querySelector('.nav-links a').focus();
});
document.addEventListener('click', event => {
  if (!menu.contains(event.target)) setMenu(false);
});
header.addEventListener('focusout',event=>{
  if (event.relatedTarget && !header.contains(event.relatedTarget)) setMenu(false);
});
document.addEventListener('keydown',event=>{
  if(event.key==='Escape' && header.classList.contains('menu-open')){
    setMenu(false);
    menu.focus();
  }
});
narrow.addEventListener('change', () => setMenu(false));
function showPage(focus = false) {
  setMenu(false);
  const signingIn = ['#login', '#form'].includes(location.hash);
  intro.hidden = signingIn;
  login.hidden = !signingIn;
  if (['#lead-story', '#content-story'].includes(location.hash)) {
    const story = document.querySelector(location.hash);
    story.closest('details').open = true;
    story.scrollIntoView({block:'center'});
  }
  document.body.classList.toggle('is-login', signingIn);
  if (signingIn && (focus || location.hash)) document.getElementById('email').focus({ preventScroll: true });
  if (focus && !signingIn && location.hash === '#intro') document.querySelector('.landing-cta').focus({ preventScroll: true });
  if (focus && (signingIn || location.hash === '#intro')) window.scrollTo(0, 0);
}
window.addEventListener('hashchange', () => showPage(true));
showPage();
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
if ('IntersectionObserver' in window && !reduced.matches) {
  document.documentElement.classList.add('motion-ready');
  const observer = new IntersectionObserver((entries, obs) => entries.forEach(entry => {
    if (entry.isIntersecting) { entry.target.classList.add('revealed'); obs.unobserve(entry.target); }
  }), { threshold: 0.12 });
  document.querySelectorAll('[data-reveal]').forEach(el => observer.observe(el));
}

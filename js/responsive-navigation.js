// Reuse the actual rail: permissions, links and selected states stay in one place.
export function installResponsiveNavigation() {
  const rail = document.querySelector('.rail');
  const shell = document.querySelector('.shell');
  const toggle = document.getElementById('mobile-menu-toggle');
  const title = document.getElementById('mobile-page-title');
  const dialog = document.getElementById('harta-navigation');
  const media = window.matchMedia('(max-width: 860px)');
  const shortcuts=document.querySelector('.hub-shortcuts');
  const account=document.querySelector('.main > .topbar');
  const accountAnchor=account.nextElementSibling;
  const primary=rail.querySelector('.studio-primary-nav');
  const parent=primary.parentElement;
  const shortNames={workbench:'今日',prospecting:'找客','content-home':'内容',conversations:'客户','account-review':'分析'};
  for(const link of primary.querySelectorAll('[data-nav]')){
    const label=link.textContent.trim();
    link.setAttribute('aria-label',label);
    link.dataset.short=shortNames[link.dataset.nav]||label;
  }
  function placePrimary(){
    const home=media.matches&&!dialog.open?shortcuts:parent;
    if(primary.parentElement!==home)home.prepend(primary);
  }
  const close = () => { if (dialog.open) dialog.close();placePrimary(); };
  const layout = () => {
    close();
    if (media.matches) {
      rail.append(account);
      dialog.append(rail);
    } else {
      shell.prepend(rail);
      accountAnchor.before(account);
    }
  };
  toggle.addEventListener('click', () => {
    if (dialog.open) close();
    else { dialog.showModal();placePrimary(); toggle.setAttribute('aria-expanded', 'true'); }
  });
  rail.querySelector('[data-close-navigation]').addEventListener('click', close);
  dialog.addEventListener('close', () => {placePrimary();toggle.setAttribute('aria-expanded','false');});
  dialog.addEventListener('click', event => { if (event.target === dialog) close(); });
  media.addEventListener('change', layout);
  layout();
  const more=rail.querySelector('.rail-more');
  document.addEventListener('click',event=>{if(more.open&&!more.contains(event.target))more.open=false;});
  document.addEventListener('keydown',event=>{if(event.key==='Escape'&&more.open){more.open=false;more.querySelector('summary').focus();}});
  return view => {
    const active=primary.querySelector(`[data-nav="${view}"]`)||rail.querySelector(`[data-nav="${view}"]`);
    title.textContent=active?.getAttribute('aria-label')||active?.textContent.trim()||'工作台';
    close();
  };
}

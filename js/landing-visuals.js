// The drawing stays intact without motion. Only the wings need a new silhouette per beat.
const scene = document.querySelector('.landscape-scene');
const toggle = document.querySelector('.landscape-toggle');
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const flock = scene.querySelector('.flock');
const wingsUp = 'M-25 -9 Q-8 -7 0 -1 Q5 -8 22 -13 Q11 -8 6 -2 L2 1 L4 3 L0 2 L-5 6 L-4 2 Q-11 -5 -25 -9Z';
const wingsDown = 'M-21 11 Q-8 0 0 -1 Q10 -2 20 8 Q10 3 6 2 L2 1 L4 3 L0 2 L-5 6 L-4 2 Q-12 4 -21 11Z';
const formation = [
  [885,314,.64,6], [932,275,.92,-14], [972,300,.4,7], [995,248,.42,21],
  [849,352,.36,-7], [923,340,.31,-16], [804,344,.26,10],
];
for (const [x,y,size,angle] of formation) {
  const bird = document.createElementNS(flock.namespaceURI, 'path');
  bird.setAttribute('transform', `translate(${x} ${y}) rotate(${angle}) scale(${size})`);
  bird.setAttribute('d', wingsUp);
  flock.append(bird);
}

function animateDawn(gsap) {
  const sceneTime = gsap.timeline({paused:true});
  const at = selector => scene.querySelector(selector);
  // Move exactly one texture width. Both ends of each loop show the same pixels.
  for (const [layer,seconds] of [['.high-clouds',59],['.wind',36],['.wisps',23],['.mist',48]]) {
    sceneTime.to(at(layer), {xPercent:-50, duration:seconds, repeat:-1, ease:'none'}, 0);
  }
  const breathe = {repeat:-1, yoyo:true, ease:'sine.inOut'};
  sceneTime
    .fromTo(at('.sun'), {yPercent:11}, {...breathe, yPercent:-14, duration:9}, 0)
    .to(at('.peaks'), {...breathe, scale:1.045, transformOrigin:'40% 90%', duration:13}, 0)
    .to(at('.valley'), {...breathe, scale:1.085, transformOrigin:'65% 85%', duration:11}, 0)
    .to(at('.ridge'), {...breathe, scale:1.095, duration:9}, 0);

  // A gliding arc between beats keeps the flock above the text and behind the antlers.
  const flight = gsap.timeline({repeat:-1})
    .fromTo(flock, {x:-52,y:42,opacity:0}, {x:865, duration:13, ease:'none'}, 0)
    .to(flock, {opacity:1, duration:.7}, 0)
    .to(flock, {y:-122, duration:5.8, ease:'sine.out'}, 0)
    .to(flock, {y:-68, duration:3.5, ease:'sine.inOut'}, 5.8)
    .to(flock, {y:-151, duration:3.7, ease:'sine.inOut'}, 9.3)
    .to(flock, {opacity:0, duration:1}, 12);
  sceneTime.add(flight, 0);
  Array.from(flock.children).forEach((bird, i) => {
    const beat = gsap.timeline({repeat:-1, repeatDelay:.48 + i*.086});
    beat.to(bird, {attr:{d:wingsDown}, duration:.28+i*.012, ease:'sine.inOut', repeat:3, yoyo:true});
    sceneTime.add(beat, i*.13);
  });
  return sceneTime.time(.8);
}

let paused = reduced.matches;
let visible = false;
let timeline;
function sync() {
  timeline?.paused(paused || !visible || document.hidden);
  toggle.disabled = reduced.matches || !timeline;
  toggle.hidden = toggle.disabled;
  toggle.title = paused ? '播放背景动效' : '暂停背景动效';
  toggle.setAttribute('aria-label', toggle.title);
  toggle.setAttribute('aria-pressed', String(paused));
}
toggle.addEventListener('click', () => { paused = !paused; sync(); });
document.addEventListener('visibilitychange', sync);
window.addEventListener('pagehide', () => timeline?.pause());
window.addEventListener('pageshow', sync);
new IntersectionObserver(([entry]) => {
  visible = entry.isIntersecting;
  sync();
}).observe(scene);

function configure() {
  if (reduced.matches) {
    paused = true;
    timeline?.revert();
    timeline = undefined;
    sync();
    return;
  }
  if (!window.gsap || timeline) return;
  timeline = animateDawn(window.gsap);
  sync();
}
reduced.addEventListener('change', configure);
configure();

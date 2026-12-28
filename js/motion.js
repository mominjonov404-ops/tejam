// Light scroll-reveal for headings and images.
// Only transform and opacity are animated, each element plays once, and the
// observer disconnects per element. Disabled for reduced-motion and low-end devices.

const SELECTORS = '.page-title, .section-title, .hero h1, .card h2, .product-media img, .detail-media img, .product-placeholder';

const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const lowEnd = (navigator.hardwareConcurrency || 8) <= 2 || (navigator.deviceMemory || 8) <= 2;

function play(el) {
  const isMedia = el.tagName === 'IMG' || el.classList.contains('product-placeholder');
  const from = isMedia ? { opacity: 0, scale: 1.04 } : { opacity: 0, y: 14 };
  window.gsap.fromTo(el, from, {
    opacity: 1,
    y: 0,
    scale: 1,
    duration: lowEnd ? 0.3 : 0.55,
    ease: 'power2.out',
    clearProps: 'transform,opacity',
  });
}

export function initMotion() {
  if (reduced || lowEnd || !window.gsap || !('IntersectionObserver' in window)) return;
  const app = document.getElementById('app');
  if (!app) return;

  const io = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      io.unobserve(entry.target);
      play(entry.target);
    }
  }, { rootMargin: '0px 0px -8% 0px', threshold: 0.12 });

  const scan = () => {
    app.querySelectorAll(SELECTORS).forEach((el) => {
      if (el.dataset.motion) return;
      el.dataset.motion = '1';
      io.observe(el);
    });
  };

  let timer;
  new MutationObserver(() => {
    clearTimeout(timer);
    timer = setTimeout(scan, 80);
  }).observe(app, { childList: true, subtree: true });
  scan();
}

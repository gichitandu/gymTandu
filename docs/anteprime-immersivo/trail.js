// Prototipo della scia «stella cadente» (sarà portato in un servizio Angular eseguito fuori da NgZone).
// Principi: un solo canvas, nessun lavoro quando non c'è nulla da disegnare, listener passivi,
// devicePixelRatio limitato, mai sopra campi di input, spento con prefers-reduced-motion.
(() => {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const INTENSITY = {sobria: {life: 170, width: 2.2, glow: 0.6}, standard: {life: 230, width: 3, glow: 1}, piena: {life: 300, width: 3.8, glow: 1.3}};
  const cfg = INTENSITY[new URLSearchParams(location.search).get('fx') || 'standard'];
  const coarse = matchMedia('(pointer: coarse)').matches;
  const dpr = Math.min(devicePixelRatio || 1, coarse ? 1.5 : 2);
  const cv = Object.assign(document.createElement('canvas'), {ariaHidden: 'true'});
  cv.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:4';
  document.body.append(cv);
  const g = cv.getContext('2d');
  const size = () => {cv.width = innerWidth * dpr; cv.height = innerHeight * dpr; g.setTransform(dpr, 0, 0, dpr, 0, 0);};
  size(); addEventListener('resize', size, {passive: true});

  const css = getComputedStyle(document.documentElement);
  const light = css.colorScheme === 'light' || document.documentElement.dataset.t === 'oro';
  const hex = (css.getPropertyValue('--accent').trim() || '#6FA6FF').replace('#', '');
  const [R, G, B] = [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16));
  const rgba = a => `rgba(${R},${G},${B},${a})`;

  const quiet = el => !!el?.closest?.('input,textarea,select,[contenteditable],[data-fx-quiet]');
  const pts = [], pulses = [];
  let raf = 0;
  const wake = () => {if (!raf && !document.hidden) raf = requestAnimationFrame(frame);};

  addEventListener('pointermove', e => {
    if (quiet(e.target)) {pts.length = 0; return;}
    for (const ev of e.getCoalescedEvents?.() ?? [e]) pts.push({x: ev.clientX, y: ev.clientY, t: performance.now()});
    wake();
  }, {passive: true});
  // Lo scroll col dito genera pointercancel: la scia si ferma e non segue lo scorrimento.
  addEventListener('pointercancel', () => {pts.length = 0;}, {passive: true});
  addEventListener('pointerdown', e => {
    if (quiet(e.target)) return;
    pulses.push({x: e.clientX, y: e.clientY, t: performance.now(), a: Math.random() * Math.PI});
    wake();
  }, {passive: true});
  document.addEventListener('visibilitychange', () => {if (document.hidden) {cancelAnimationFrame(raf); raf = 0; pts.length = 0;}});

  const easeOut = t => 1 - Math.pow(1 - t, 3);
  function frame(now) {
    raf = 0;
    g.clearRect(0, 0, innerWidth, innerHeight);
    g.globalCompositeOperation = light ? 'source-over' : 'lighter';
    while (pts.length && now - pts[0].t > cfg.life) pts.shift();

    if (pts.length > 1) {
      const head = pts[pts.length - 1], prev = pts[Math.max(0, pts.length - 4)];
      const speed = Math.hypot(head.x - prev.x, head.y - prev.y) / Math.max(1, head.t - prev.t); // px/ms
      const k = Math.min(1, speed / 1.6);                     // 0 = fermo, 1 = gesto rapido
      g.lineCap = 'round';
      for (let i = 1; i < pts.length; i++) {
        const p = pts[i - 1], c = pts[i];
        const age = 1 - (now - c.t) / cfg.life;               // 1 alla testa, 0 in coda
        const f = Math.pow(age, 1.6);
        g.strokeStyle = rgba((light ? 0.55 : 0.75) * f * (0.35 + 0.65 * k));
        g.lineWidth = Math.max(0.4, cfg.width * f * (0.45 + 0.55 * k));
        g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(c.x, c.y); g.stroke();
      }
      const r = (5 + 7 * k) * cfg.glow, fresh = 1 - Math.min(1, (now - head.t) / cfg.life);
      const glow = g.createRadialGradient(head.x, head.y, 0, head.x, head.y, r);
      glow.addColorStop(0, light ? rgba(0.55 * fresh) : `rgba(255,255,255,${0.9 * fresh})`);
      glow.addColorStop(0.35, rgba(0.45 * fresh));
      glow.addColorStop(1, rgba(0));
      g.fillStyle = glow; g.beginPath(); g.arc(head.x, head.y, r, 0, 7); g.fill();
    }

    for (let i = pulses.length - 1; i >= 0; i--) {
      const p = pulses[i], t = (now - p.t) / 420;
      if (t >= 1) {pulses.splice(i, 1); continue;}
      const e = easeOut(t), a = (1 - t) * (light ? 0.5 : 0.6);
      g.strokeStyle = rgba(a); g.lineWidth = 1.25;
      g.beginPath(); g.arc(p.x, p.y, 6 + 20 * e, 0, 7); g.stroke();
      g.lineWidth = 1.1; g.lineCap = 'round';
      for (let s = 0; s < 5; s++) {                            // cinque brevi scie radiali
        const ang = p.a + s * (Math.PI * 2 / 5), r0 = 8 + 16 * e, r1 = r0 + 6 * (1 - t);
        g.strokeStyle = rgba(a * 0.9);
        g.beginPath(); g.moveTo(p.x + Math.cos(ang) * r0, p.y + Math.sin(ang) * r0); g.lineTo(p.x + Math.cos(ang) * r1, p.y + Math.sin(ang) * r1); g.stroke();
      }
    }
    if (pts.length > 1 || pulses.length) wake();
    else g.clearRect(0, 0, innerWidth, innerHeight);
  }
})();

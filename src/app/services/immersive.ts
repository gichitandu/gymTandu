import { DestroyRef, Injectable, NgZone, effect, inject, signal, untracked } from '@angular/core';
import { NavigationEnd, NavigationStart, Router } from '@angular/router';
import { ThemeService } from './theme';
import { isHubUrl } from '../hub/hub-access';
import type { ImmersiveScene, SceneColors, SceneIntensity } from './immersive-scene';

/** Preferenze dell'esperienza immersiva: legate al dispositivo, perché dipendono dalle sue prestazioni. */
export interface ImmersiveSettings {
  background: boolean;
  particles: boolean;
  sounds: boolean;
  volume: number;
  intensity: SceneIntensity;
}
export const IMMERSIVE_SETTINGS_KEY = 'gymtrack-immersive-v1';
export const DEFAULT_IMMERSIVE: ImmersiveSettings = { background: true, particles: true, sounds: false, volume: 35, intensity: 'standard' };

export function readImmersiveSettings(raw: string | null): ImmersiveSettings {
  try {
    const value = JSON.parse(raw || 'null') as Partial<ImmersiveSettings> | null;
    if (!value || typeof value !== 'object') return { ...DEFAULT_IMMERSIVE };
    return {
      background: typeof value.background === 'boolean' ? value.background : DEFAULT_IMMERSIVE.background,
      particles: typeof value.particles === 'boolean' ? value.particles : DEFAULT_IMMERSIVE.particles,
      sounds: typeof value.sounds === 'boolean' ? value.sounds : DEFAULT_IMMERSIVE.sounds,
      volume: typeof value.volume === 'number' && value.volume >= 0 && value.volume <= 100 ? Math.round(value.volume) : DEFAULT_IMMERSIVE.volume,
      intensity: value.intensity === 'sobria' || value.intensity === 'piena' || value.intensity === 'standard' ? value.intensity : DEFAULT_IMMERSIVE.intensity,
    };
  } catch {
    return { ...DEFAULT_IMMERSIVE };
  }
}

const TRAIL: Record<SceneIntensity, { life: number; width: number; glow: number }> = {
  sobria: { life: 170, width: 2.2, glow: 0.7 },
  standard: { life: 240, width: 3, glow: 1 },
  piena: { life: 320, width: 3.8, glow: 1.3 },
};
/** Zone in cui particelle e scia non compaiono mai: campi e registrazione delle serie. */
const QUIET = 'input,textarea,select,[contenteditable],gt-active-workout,[data-fx-quiet],dialog[open]';

/**
 * Sfondo spaziale, scia del puntatore e impulso al tocco dello stile «3D».
 * Tutto gira fuori dalla change detection di Angular e si ferma quando la pagina non è visibile.
 */
@Injectable({ providedIn: 'root' })
export class ImmersiveService {
  private zone = inject(NgZone);
  private theme = inject(ThemeService);
  private router = inject(Router, { optional: true });
  readonly settings = signal<ImmersiveSettings>(this.load());
  readonly active = signal(false);
  /** GT Hub e GT Garage hanno la propria cornice: lo stile 3D vale solo per GymTrack. */
  private readonly gym = signal(true);
  readonly reducedMotion = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  private scene: ImmersiveScene | null = null;
  private loading: Promise<void> | null = null;
  private sceneCanvas: HTMLCanvasElement | null = null;
  private fxCanvas: HTMLCanvasElement | null = null;
  private fx: CanvasRenderingContext2D | null = null;
  private trail: { x: number; y: number; t: number }[] = [];
  private pulses: { x: number; y: number; t: number; a: number }[] = [];
  private fxFrame = 0;
  private focus = false;
  private accent: [number, number, number] = [111, 166, 255];
  private listening = false;

  constructor() {
    if (typeof document === 'undefined') return;
    effect(() => {
      const on = this.theme.config().style === '3d' && this.gym(), settings = this.settings();
      this.theme.systemLight();
      untracked(() => this.sync(on, settings));
    });
    this.router?.events.subscribe((event) => {
      if (event instanceof NavigationStart && event.url.startsWith('/sessione') && !this.focus && this.scene) { this.scene.warp(); this.flash(); }
      if (event instanceof NavigationEnd) { this.gym.set(!isHubUrl(event.urlAfterRedirects)); this.setFocus(event.urlAfterRedirects.startsWith('/sessione')); }
    });
    inject(DestroyRef).onDestroy(() => this.stop());
  }

  update(patch: Partial<ImmersiveSettings>) {
    const next = { ...this.settings(), ...patch };
    this.settings.set(next);
    try { localStorage.setItem(IMMERSIVE_SETTINGS_KEY, JSON.stringify(next)); } catch { /* preferenza solo di sessione */ }
  }

  private load(): ImmersiveSettings {
    try { return readImmersiveSettings(localStorage.getItem(IMMERSIVE_SETTINGS_KEY)); } catch { return { ...DEFAULT_IMMERSIVE }; }
  }

  private colors(): SceneColors {
    const style = getComputedStyle(document.body);
    const read = (name: string, fallback: string) => {
      const value = style.getPropertyValue(name).trim();
      return /^#[0-9a-fA-F]{6}$/.test(value) ? value : fallback;
    };
    return { background: read('--bg', '#060A12'), accent: read('--accent', '#6FA6FF'), text: read('--text', '#E8EDF5'), light: document.body.classList.contains('light') };
  }

  private sync(on: boolean, settings: ImmersiveSettings) {
    this.active.set(on);
    document.body.classList.toggle('immersive-space', on && settings.background);
    if (!on) { this.stop(); return; }
    this.zone.runOutsideAngular(() => {
      this.listen();
      this.boot();
      const colors = this.colors();
      this.accent = [1, 3, 5].map((i) => parseInt(colors.accent.slice(i, i + 2), 16)) as [number, number, number];
      if (!settings.background) { this.disposeScene(); return; }
      const options = { colors, intensity: settings.intensity, particles: settings.particles, reducedMotion: this.reducedMotion, small: innerWidth < 760 || matchMedia('(pointer: coarse)').matches };
      if (this.scene) { this.scene.update(options); return; }
      if (this.loading) return;
      const canvas = this.sceneCanvas ?? Object.assign(document.createElement('canvas'), { className: 'gt-space' });
      canvas.setAttribute('aria-hidden', 'true');
      this.sceneCanvas = canvas;
      if (!canvas.isConnected) document.body.prepend(canvas);
      this.loading = import('./immersive-scene').then(({ createImmersiveScene }) => {
        this.loading = null;
        if (!this.active() || !this.settings().background) return;
        try {
          this.scene = createImmersiveScene(canvas, { ...options, colors: this.colors() });
          this.scene.setFocus(this.focus);
          document.body.classList.remove('immersive-fallback');
        } catch {
          // WebGL non disponibile: resta lo sfondo CSS leggero.
          document.body.classList.add('immersive-fallback');
        }
      }).catch(() => { this.loading = null; document.body.classList.add('immersive-fallback'); });
    });
  }

  /** Lampo breve a metà del salto iperspaziale. */
  private flash(delay = 380) {
    if (this.reducedMotion) return;
    setTimeout(() => {
      const flash = Object.assign(document.createElement('div'), { className: 'x3-flash' });
      flash.setAttribute('aria-hidden', 'true');
      document.body.append(flash);
      setTimeout(() => flash.remove(), 700);
    }, delay);
  }

  /**
   * Banner breve e non bloccante per i momenti chiave (record, nuovo livello), solo con lo stile 3D.
   * Il testo arriva dai dati: si scrive con textContent, mai come markup.
   */
  celebrate(event: { kind: 'record' | 'level'; title: string; detail: string }) {
    if (!this.active() || typeof document === 'undefined') return;
    this.zone.runOutsideAngular(() => {
      document.querySelector('.x3-toast')?.remove();
      const toast = document.createElement('div');
      toast.className = 'x3-toast x3-toast-' + event.kind;
      toast.setAttribute('role', 'status');
      toast.setAttribute('aria-live', 'polite');
      const path = event.kind === 'record'
        ? 'M8 3h8v5a4 4 0 0 1-8 0zM8 5H4v3a4 4 0 0 0 4 4m8-7h4v3a4 4 0 0 1-4 4m-4 0v6m-4 3h8m-4-3-3 3m3-3 3 3'
        : 'M12 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2zM19 2v4M21 4h-4';
      toast.innerHTML = `<span class="x3-toast-hex" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg></span><span class="x3-toast-text"><b></b><small></small></span>`;
      toast.querySelector('b')!.textContent = event.title;
      toast.querySelector('small')!.textContent = event.detail;
      document.body.append(toast);
      requestAnimationFrame(() => requestAnimationFrame(() => toast.classList.add('on')));
      if (event.kind === 'level') this.flash(0);
      setTimeout(() => { toast.classList.remove('on'); setTimeout(() => toast.remove(), 500); }, 2800);
    });
  }

  /** Avvio: logo che si disegna e tre righe di stato, una volta per sessione; un tocco lo salta. */
  private boot() {
    if (this.reducedMotion || document.querySelector('.x3-boot')) return;
    try { if (sessionStorage.getItem('gymtrack-3d-boot') === '1') return; sessionStorage.setItem('gymtrack-3d-boot', '1'); } catch { return; }
    const boot = document.createElement('div');
    boot.className = 'x3-boot';
    boot.setAttribute('role', 'status');
    boot.innerHTML = '<div class="x3-boot-logo"><svg viewBox="0 0 104 104" aria-hidden="true"><circle cx="52" cy="52" r="48"/></svg><span>GT</span></div>'
      + '<ol><li>Archivio sul dispositivo<em>pronto</em></li><li>Scena spaziale<em>caricata</em></li><li>GymTrack<em>attivo</em></li></ol>'
      + '<div class="x3-boot-bar"><i></i></div><p>Tocca per entrare</p>';
    document.body.append(boot);
    let closed = false;
    const close = () => { if (closed) return; closed = true; boot.classList.add('off'); setTimeout(() => boot.remove(), 800); };
    boot.addEventListener('click', close);
    boot.querySelectorAll('li').forEach((line, i) => setTimeout(() => line.classList.add('on'), 250 + i * 330));
    requestAnimationFrame(() => requestAnimationFrame(() => boot.classList.add('run')));
    setTimeout(close, 1700);
  }

  private setFocus(focus: boolean) {
    this.focus = focus;
    document.body.classList.toggle('immersive-focus', focus);
    this.scene?.setFocus(focus);
    if (focus) this.trail.length = 0;
  }

  private disposeScene() {
    this.scene?.dispose();
    this.scene = null;
    this.sceneCanvas?.remove();
    this.sceneCanvas = null;
  }

  private stop() {
    this.disposeScene();
    this.fxCanvas?.remove();
    this.fxCanvas = null;
    this.fx = null;
    this.trail.length = 0;
    this.pulses.length = 0;
    document.body.classList.remove('immersive-space', 'immersive-fallback', 'immersive-focus');
  }

  private listen() {
    if (this.listening) return;
    this.listening = true;
    const quiet = (target: EventTarget | null) => !!(target as Element | null)?.closest?.(QUIET);
    addEventListener('pointermove', (event) => {
      if (!this.active()) return;
      this.scene?.pointer(event.clientX, event.clientY);
      if (event.pointerType === 'mouse' && !this.reducedMotion) this.tilt(event);
      if (!this.trailOn()) return;
      if (quiet(event.target)) { this.trail.length = 0; return; }
      const now = performance.now();
      for (const e of event.getCoalescedEvents?.() ?? [event]) this.trail.push({ x: e.clientX, y: e.clientY, t: now });
      this.wakeFx();
    }, { passive: true });
    // Lo scroll col dito genera pointercancel: la scia si ferma e non insegue lo scorrimento.
    addEventListener('pointercancel', () => { this.trail.length = 0; }, { passive: true });
    addEventListener('pointerdown', (event) => {
      if (!this.active() || !this.trailOn() || quiet(event.target)) return;
      this.pulses.push({ x: event.clientX, y: event.clientY, t: performance.now(), a: Math.random() * Math.PI * 2 });
      this.wakeFx();
    }, { passive: true });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) { this.scene?.pause(); cancelAnimationFrame(this.fxFrame); this.fxFrame = 0; this.trail.length = 0; }
      else this.scene?.resume();
    });
  }

  private tilted: HTMLElement | null = null;
  /** Inclinazione 3D del pannello sotto il puntatore (massimo 3,5°) con riflesso che lo segue. */
  private tilt(event: PointerEvent) {
    const target = event.target as Element | null;
    const panel = target?.closest?.(QUIET) ? null : target?.closest?.('gt-shell main :is(.x3-panel,.su-card,.card,.rc3-card,.ref-card)') as HTMLElement | null;
    if (this.tilted && this.tilted !== panel) {
      this.tilted.classList.remove('x3-live');
      this.tilted.style.removeProperty('--x3-rx');
      this.tilted.style.removeProperty('--x3-ry');
      this.tilted = null;
    }
    if (!panel) return;
    const box = panel.getBoundingClientRect(), x = (event.clientX - box.left) / box.width, y = (event.clientY - box.top) / box.height;
    panel.classList.add('x3-live');
    panel.style.setProperty('--x3-rx', ((0.5 - y) * 5).toFixed(2) + 'deg');
    panel.style.setProperty('--x3-ry', ((x - 0.5) * 7).toFixed(2) + 'deg');
    panel.style.setProperty('--x3-mx', (x * 100).toFixed(1) + '%');
    panel.style.setProperty('--x3-my', (y * 100).toFixed(1) + '%');
    this.tilted = panel;
  }

  private trailOn() { return !this.reducedMotion && this.settings().particles && !this.focus; }

  private ensureFx() {
    if (this.fx) return this.fx;
    const canvas = Object.assign(document.createElement('canvas'), { className: 'gt-trail' });
    canvas.setAttribute('aria-hidden', 'true');
    document.body.append(canvas);
    const size = () => {
      const ratio = Math.min(devicePixelRatio || 1, matchMedia('(pointer: coarse)').matches ? 1.5 : 2);
      canvas.width = innerWidth * ratio; canvas.height = innerHeight * ratio;
      this.fx?.setTransform(ratio, 0, 0, ratio, 0, 0);
    };
    this.fxCanvas = canvas;
    this.fx = canvas.getContext('2d');
    size();
    addEventListener('resize', size, { passive: true });
    return this.fx;
  }

  private wakeFx() { if (!this.fxFrame && !document.hidden) this.fxFrame = requestAnimationFrame((now) => this.drawFx(now)); }

  private drawFx(now: number) {
    this.fxFrame = 0;
    const g = this.ensureFx();
    if (!g) return;
    const config = TRAIL[this.settings().intensity], light = document.body.classList.contains('light'), [r, gr, b] = this.accent;
    const rgba = (a: number) => `rgba(${r},${gr},${b},${a})`;
    g.clearRect(0, 0, innerWidth, innerHeight);
    g.globalCompositeOperation = light ? 'source-over' : 'lighter';
    const trail = this.trail;
    while (trail.length && now - trail[0].t > config.life) trail.shift();
    if (trail.length > 1) {
      // Stella cadente: testa luminosa, coda affusolata; lunghezza e intensità crescono con la velocità.
      const head = trail[trail.length - 1], prev = trail[Math.max(0, trail.length - 4)];
      const speed = Math.min(1, Math.hypot(head.x - prev.x, head.y - prev.y) / Math.max(1, head.t - prev.t) / 1.6);
      g.lineCap = 'round';
      for (let i = 1; i < trail.length; i++) {
        const a = trail[i - 1], q = trail[i], f = Math.pow(Math.max(0, 1 - (now - q.t) / config.life), 1.6);
        g.strokeStyle = rgba((light ? 0.6 : 0.8) * f * (0.35 + 0.65 * speed));
        g.lineWidth = Math.max(0.4, config.width * f * (0.45 + 0.55 * speed));
        g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(q.x, q.y); g.stroke();
      }
      const radius = (5 + 7 * speed) * config.glow, fresh = 1 - Math.min(1, (now - head.t) / config.life);
      const glow = g.createRadialGradient(head.x, head.y, 0, head.x, head.y, radius);
      glow.addColorStop(0, light ? rgba(0.6 * fresh) : `rgba(255,255,255,${0.9 * fresh})`);
      glow.addColorStop(0.35, rgba(0.45 * fresh));
      glow.addColorStop(1, rgba(0));
      g.fillStyle = glow; g.beginPath(); g.arc(head.x, head.y, radius, 0, Math.PI * 2); g.fill();
    }
    for (let i = this.pulses.length - 1; i >= 0; i--) {
      const p = this.pulses[i], t = (now - p.t) / 420;
      if (t >= 1) { this.pulses.splice(i, 1); continue; }
      const e = 1 - Math.pow(1 - t, 3), alpha = (1 - t) * (light ? 0.55 : 0.65);
      g.strokeStyle = rgba(alpha); g.lineWidth = 1.25;
      g.beginPath(); g.arc(p.x, p.y, 6 + 20 * e, 0, Math.PI * 2); g.stroke();
      g.lineWidth = 1.1; g.lineCap = 'round';
      for (let s = 0; s < 5; s++) {
        const angle = p.a + s * (Math.PI * 2 / 5), r0 = 8 + 16 * e, r1 = r0 + 6 * (1 - t);
        g.beginPath(); g.moveTo(p.x + Math.cos(angle) * r0, p.y + Math.sin(angle) * r0); g.lineTo(p.x + Math.cos(angle) * r1, p.y + Math.sin(angle) * r1); g.stroke();
      }
    }
    if (trail.length > 1 || this.pulses.length) this.wakeFx();
    else g.clearRect(0, 0, innerWidth, innerHeight);
  }
}

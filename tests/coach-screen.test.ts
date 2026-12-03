import '@angular/compiler';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { coachScreen } from '../src/app/coach-ui/universe-model';
import { DEFAULT_IMMERSIVE, readImmersiveSettings } from '../src/app/services/immersive';

const base = { style3d: true, legacy: false, lost: false, classic: false };
const screen = (o: Partial<typeof base> & { webgl?: boolean } = {}) => coachScreen({ ...base, ...o, webgl: () => o.webgl ?? true });

describe('Coach 3D: quale schermata mostra /coach', () => {
  it('con lo stile 3D e WebGL il sistema solare a tutto schermo è la scelta predefinita', () => {
    expect(screen()).toBe('universe');
  });
  it('«Piano e profilo» apre le schede del coach solo per questa visita', () => {
    expect(screen({ classic: true })).toBe('plan');
    expect(screen({ classic: false })).toBe('universe');
  });
  it('«Coach classico» riporta la pagina di prima, anche se l’utente era nelle schede', () => {
    expect(screen({ legacy: true })).toBe('legacy');
    expect(screen({ legacy: true, classic: true })).toBe('legacy');
  });
  it('senza WebGL o a contesto perso torna la pagina di prima', () => {
    expect(screen({ webgl: false })).toBe('legacy');
    expect(screen({ lost: true })).toBe('legacy');
    expect(screen({ lost: true, classic: true })).toBe('legacy');
  });
  it('con gli altri stili la pagina non cambia', () => {
    expect(screen({ style3d: false })).toBe('legacy');
  });
  it('la prova WebGL crea un contesto: si esegue solo quando il risultato serve', () => {
    let probes = 0;
    const run = (o: Partial<typeof base>) => coachScreen({ ...base, ...o, webgl: () => { probes++; return true; } });
    run({ style3d: false }); run({ legacy: true }); run({ lost: true });
    expect(probes).toBe(0);
    run({}); expect(probes).toBe(1);
  });
});

describe('Impostazione «Coach classico»', () => {
  it('è disattiva di default, anche senza preferenze salvate o con dati rovinati', () => {
    expect(DEFAULT_IMMERSIVE.legacyCoach).toBe(false);
    for (const raw of [null, '', 'non json', '[]', '"x"', '{}', '{"legacyCoach":"si"}', '{"legacyCoach":1}', '{"legacyCoach":null}'])
      expect(readImmersiveSettings(raw).legacyCoach, String(raw)).toBe(false);
  });
  it('si legge e si salva come le altre preferenze del dispositivo', () => {
    const saved = JSON.stringify({ ...DEFAULT_IMMERSIVE, legacyCoach: true, sounds: true });
    expect(readImmersiveSettings(saved)).toMatchObject({ legacyCoach: true, sounds: true, background: true });
    expect(readImmersiveSettings(JSON.stringify({ ...DEFAULT_IMMERSIVE, legacyCoach: false })).legacyCoach).toBe(false);
  });
  it('le preferenze salvate prima di questa versione (senza il campo) restano valide', () => {
    const old = { background: false, particles: false, sounds: true, volume: 60, intensity: 'piena' };
    expect(readImmersiveSettings(JSON.stringify(old))).toEqual({ ...old, legacyCoach: false });
  });
});

describe('Pannelli del Coach 3D: righe leggibili in orizzontale', () => {
  const source = readFileSync(new URL('../src/app/coach-ui/coach-universe.component.ts', import.meta.url), 'utf8');
  const rule = (selector: string) => {
    const match = source.match(new RegExp('(^|\\n)' + selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\{([^}]*)\\}'));
    expect(match, selector).toBeTruthy();
    return match![2];
  };
  it('il nome non viene schiacciato dal testo a destra (caso «Gambe» a capo lettera per lettera)', () => {
    // la regressione: griglia «1fr auto» con overflow-wrap:anywhere sul nome, che poteva ridursi a una lettera per riga
    expect(rule('.li')).toMatch(/display:flex/);
    expect(rule('.li')).toMatch(/flex-wrap:wrap/);
    expect(rule('.li')).not.toMatch(/grid-template-columns/);
    expect(rule('.li .t')).toMatch(/flex:1 1 9rem/);
    expect(rule('.li .t')).toMatch(/min-width:0/);
    expect(rule('.li .t')).not.toMatch(/overflow-wrap:anywhere/);
    expect(rule('.li .s')).toMatch(/margin-left:auto/);
  });
  it('a tutto schermo i comandi non riusano la classe delle barre di avanzamento', () => {
    // la regressione: «.bar» dei comandi veniva sovrascritta da «.bar» delle barre (2px, posizione relativa)
    expect(source).toContain('<div class="cmds">');
    expect(rule('.cmds')).toMatch(/position:absolute/);
    expect(rule('.cmds')).toMatch(/bottom:0/);
    expect(source.match(/\n\.bar\{/g)).toHaveLength(1);
  });
  it('il palco riempie lo schermo e rispetta le aree sicure dell’iPhone', () => {
    expect(rule('.stage')).toMatch(/height:100%/);
    expect(rule('.stage')).not.toMatch(/border-radius/);
    expect(rule('.cmds')).toMatch(/env\(safe-area-inset-bottom/);
    expect(rule('.tl')).toMatch(/env\(safe-area-inset-top/);
  });
});

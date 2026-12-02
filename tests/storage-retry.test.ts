import '@angular/compiler';
import 'fake-indexeddb/auto';
import { createEnvironmentInjector, EnvironmentInjector } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GymDatabase } from '../src/app/core/database';
import { GYM_REPOSITORY } from '../src/app/repositories/repository';
import { isTransientStorageError, retryStorage, STORAGE_INTERRUPTED_MESSAGE } from '../src/app/services/storage-retry';
import { Store } from '../src/app/services/store';
import { ActiveWorkoutComponent } from '../src/app/shared/active-workout.component';

// Messaggio reale dei casi GT-5…GT-11 del registro (WebKit su iPhone). Dati sintetici.
const WEBKIT = 'plans.bulkPut(): 2 of 2 operations failed. Errors: UnknownError: Attempt to delete range from database without an in-progress transaction';

describe('errori transitori di archiviazione', () => {
  it('riconosce i messaggi di WebKit e ignora conflitti e spazio esaurito', () => {
    expect(isTransientStorageError(new Error(WEBKIT))).toBe(true);
    expect(isTransientStorageError(new Error('Attempt to get records from database without an in-progress transaction'))).toBe(true);
    const quota = new Error('piena'); quota.name = 'QuotaExceededError';
    expect(isTransientStorageError(quota)).toBe(false);
    expect(isTransientStorageError(new Error('Archivio modificato altrove'))).toBe(false);
  });

  it('ripete una sola volta e solo per errori transitori', async () => {
    const flaky = vi.fn().mockRejectedValueOnce(new Error(WEBKIT)).mockResolvedValue('ok');
    await expect(retryStorage(flaky, 0)).resolves.toBe('ok');
    expect(flaky).toHaveBeenCalledTimes(2);
    const always = vi.fn().mockRejectedValue(new Error(WEBKIT));
    await expect(retryStorage(always, 0)).rejects.toThrow('in-progress transaction');
    expect(always).toHaveBeenCalledTimes(2);
    const other = vi.fn().mockRejectedValue(new Error('altro'));
    await expect(retryStorage(other, 0)).rejects.toThrow('altro');
    expect(other).toHaveBeenCalledTimes(1);
  });
});

describe('salvataggio con connessione interrotta', () => {
  let db: GymDatabase, injector: EnvironmentInjector, s: Store, failures: number, calls: number;
  beforeEach(async () => {
    vi.stubGlobal('document', { body: { classList: { toggle() {} } } });
    failures = 0; calls = 0;
    db = new GymDatabase('gym-retry-' + crypto.randomUUID());
    injector = createEnvironmentInjector([
      { provide: GYM_REPOSITORY, useValue: { read: () => db.snapshot(), replace: async (data: never) => { calls++; if (failures > 0) { failures--; throw new Error(WEBKIT); } return db.replace(data); } } },
      { provide: Router, useValue: { navigateByUrl: vi.fn() } },
      { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: { get: () => null } } } },
      Store,
    ], null as unknown as EnvironmentInjector);
    s = injector.get(Store);
    await vi.waitFor(() => expect(s.ready()).toBe(true));
    await s.settled();
    calls = 0;
  });
  afterEach(async () => { await s.settled(); injector.destroy(); await db.delete(); vi.unstubAllGlobals(); });

  it('una chiusura improvvisa viene ripetuta e la scheda si salva senza mostrare errori', async () => {
    failures = 1;
    expect(await s.savePlan('p', 'Piano di prova', '')).toBe(true);
    expect(calls).toBe(2);
    expect(s.error()).toBe('');
    expect(s.data().plans.map((p) => p.name)).toContain('Piano di prova');
    expect((await db.snapshot()).plans.map((p) => p.name)).toContain('Piano di prova');
  });

  it('se anche il secondo tentativo fallisce i dati restano com’erano, il messaggio è chiaro e si può riprovare', async () => {
    failures = 2;
    const before = JSON.stringify(s.data());
    expect(await s.savePlan('p', 'Piano di prova', '')).toBe(false);
    expect(s.error()).toBe(STORAGE_INTERRUPTED_MESSAGE);
    expect(JSON.stringify(s.data())).toBe(before);
    expect((await db.snapshot()).plans).toHaveLength(0);
    expect(await s.savePlan('p', 'Piano di prova', '')).toBe(true);
    expect((await db.snapshot()).plans).toHaveLength(1);
  });
});

describe('campo del peso svuotato (GT-12)', () => {
  it('fmt non va in errore con null, undefined o NaN', () => {
    const fmt = ActiveWorkoutComponent.prototype.fmt;
    expect(fmt(null)).toBe('—');
    expect(fmt(undefined)).toBe('—');
    expect(fmt(Number.NaN)).toBe('—');
    expect(fmt(82.5)).toBe('82,5');
  });

  it('formatWeight e formatVolume mostrano un trattino per valori mancanti', () => {
    const store = Object.create(Store.prototype) as Store;
    Object.defineProperty(store, 'settings', { value: () => ({ unit: 'kg' }) });
    expect(store.formatWeight(null)).toBe('—');
    expect(store.formatWeight(undefined)).toBe('—');
    expect(store.formatVolume(null)).toBe('—');
    expect(store.formatWeight(71.25)).toBe('71,25');
  });
});

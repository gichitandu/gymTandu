/**
 * Regressione: le schede del Coach salvavano createdAt/updatedAt come sola data (AAAA-MM-GG).
 * Il backup le esportava ma l'import le rifiutava, quindi la copia server diventava illeggibile
 * alla riapertura dell'app (sincronizzazione ferma su «in attesa della rete») e un file di backup
 * con una scheda Coach non si poteva ripristinare. Solo dati sintetici.
 */
import '@angular/compiler';
import 'fake-indexeddb/auto';
import { createEnvironmentInjector, EnvironmentInjector } from '@angular/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { seed } from '../src/app/core/seed';
import { GymDatabase } from '../src/app/core/database';
import { uid } from '../src/app/models/domain';
import { GYM_REPOSITORY, GymRepository } from '../src/app/repositories/repository';
import { Store } from '../src/app/services/store';
import { exportBackup, importBackup, recordTime, repairRecordTimes } from '../src/app/services/backup';
import { DEFAULT_PROFILE, generatePlan } from '../src/app/coach/index';
import { bindProfileToGymTrack, insertCoachPlan } from '../src/app/services/coach-expert-adapter';

const coachData = () => {
  const data = seed();
  insertCoachPlan(data, generatePlan(bindProfileToGymTrack(structuredClone(DEFAULT_PROFILE), data), [], '2026-11-29'));
  return data;
};

describe('istanti di creazione delle schede Coach', () => {
  it('la scheda Coach salvata supera esportazione e ripristino del backup', async () => {
    const data = coachData();
    const plan = data.plans.find(p => p.id.startsWith('coach-'))!;
    expect(plan.createdAt).toBe('2026-11-29T12:00:00.000Z');
    expect(plan.updatedAt).toBe(plan.createdAt);
    const restored = await importBackup(await exportBackup(data));
    expect(restored.plans.map(p => p.id)).toEqual(data.plans.map(p => p.id));
    expect(restored.planExercises).toHaveLength(data.planExercises.length);
  });

  it('ripristina copie server e backup già salvati con la sola data, senza cambiare il giorno', async () => {
    const data = coachData();
    const plan = data.plans.find(p => p.id.startsWith('coach-'))!;
    plan.createdAt = plan.updatedAt = '2026-11-29';
    data.exercises.push({ ...data.exercises[0], id: 'coach-exercise-legacy', name: 'Esercizio Coach legacy', createdAt: '2026-11-29' });
    const restored = await importBackup(await exportBackup(data));
    const legacyPlan = restored.plans.find(p => p.id === plan.id)!;
    expect(legacyPlan.createdAt).toBe('2026-11-29T12:00:00.000Z');
    expect(legacyPlan.updatedAt).toBe('2026-11-29T12:00:00.000Z');
    expect(restored.exercises.find(e => e.id === 'coach-exercise-legacy')!.createdAt).toBe('2026-11-29T12:00:00.000Z');
    // Gli istanti completi restano identici.
    expect(restored.exercises[0].createdAt).toBe(data.exercises[0].createdAt);
  });

  it('continua a rifiutare date inesistenti o testo arbitrario', async () => {
    for (const createdAt of ['2026-02-30', 'ieri', '2026-11-29T25:00:00Z']) {
      const data = seed();
      data.plans.push({ id: 'p', userId: 'local', name: 'Piano', description: '', createdAt, updatedAt: createdAt, active: true, archived: false });
      await expect(importBackup(await exportBackup(data))).rejects.toThrow('Dati del backup non validi');
    }
  });

  it('ripara solo il formato e una sola volta', () => {
    const data = { plans: [{ createdAt: '2026-11-01', updatedAt: '2026-11-02T08:00:00.000Z' }], exercises: [{ createdAt: '2026-10-01' }, { createdAt: '2026-10-02T09:30:00+01:00' }] } as never as Parameters<typeof repairRecordTimes>[0];
    expect(repairRecordTimes(data)).toBe(true);
    expect(data.plans[0]).toMatchObject({ createdAt: '2026-11-01T12:00:00.000Z', updatedAt: '2026-11-02T08:00:00.000Z' });
    expect(data.exercises.map(e => e.createdAt)).toEqual(['2026-10-01T12:00:00.000Z', '2026-10-02T09:30:00+01:00']);
    expect(repairRecordTimes(data)).toBe(false);
    expect(recordTime('2026-11-02T08:00:00.000Z')).toBe('2026-11-02T08:00:00.000Z');
  });
});

describe('riparazione dell’archivio locale all’apertura', () => {
  let db: GymDatabase | undefined, injector: EnvironmentInjector | undefined;
  afterEach(async () => { injector?.destroy(); await db?.delete(); vi.unstubAllGlobals(); });

  it('converte le date-solo già salvate sul dispositivo e rende di nuovo esportabile l’archivio', async () => {
    vi.stubGlobal('document', { body: { classList: { toggle: () => {} } } });
    db = new GymDatabase('coach-record-times-' + uid());
    const legacy = coachData();
    const plan = legacy.plans.find(p => p.id.startsWith('coach-'))!;
    plan.createdAt = plan.updatedAt = '2026-11-29';
    await db.replace(legacy);
    const repo: GymRepository = { read: () => db!.snapshot(), replace: d => db!.replace(d) };
    injector = createEnvironmentInjector([{ provide: GYM_REPOSITORY, useValue: repo }, Store], null as unknown as EnvironmentInjector);
    const store = injector.get(Store);
    await vi.waitFor(() => expect(store.ready()).toBe(true));
    expect(store.data().plans.find(p => p.id === plan.id)!.createdAt).toBe('2026-11-29T12:00:00.000Z');
    const stored = await db.snapshot();
    expect(stored.plans.find(p => p.id === plan.id)!.updatedAt).toBe('2026-11-29T12:00:00.000Z');
    // Nessun altro dato toccato.
    expect(stored.planExercises).toEqual(legacy.planExercises);
    expect(stored.days).toEqual(legacy.days);
    await expect(importBackup(await exportBackup(store.data()))).resolves.toBeTruthy();
  });
});

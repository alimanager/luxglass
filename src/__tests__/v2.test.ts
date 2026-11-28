import { describe, expect, it } from 'vitest';
import { computeMetrics, skinFromRgb } from '../lib/faceMetrics';
import { classifyIris } from '../lib/faceFeatures';
import { scoreFit } from '../lib/fit';
import { scoreFitV2 } from '../lib/fitV2';
import { rankGlasses, type Profile } from '../lib/recommendations';
import { specForGlasses } from '../three/frameSpec';
import { syntheticFace } from './syntheticFace';

const skin = skinFromRgb(205, 160, 135);
const face = (o: Parameters<typeof syntheticFace>[0] = {}) => computeMetrics(syntheticFace(o), skin);
const frame = (style: string, color = 'Noir', material = '') => ({
  spec: specForGlasses({ style, color, material }),
  color,
  price: 200,
  style,
});
const profile = (p: Partial<Profile> = {}): Profile => ({ firstName: '', style: 'classique', budget: 'mid', ...p });
const has = (r: { reasons: { text: string }[] }, part: string) => r.reasons.some((x) => x.text.includes(part));

describe('mesures v2', () => {
  it('lit la largeur du nez', () => {
    expect(face({ alar: 26 }).features!.noseWidth).toBe('fin');
    expect(face({ alar: 32 }).features!.noseWidth).toBe('moyen');
    expect(face({ alar: 40 }).features!.noseWidth).toBe('large');
  });
  it('une mâchoire plus large a un angle plus fermé', () => {
    expect(face({ jaw: 122 }).features!.jawAngleDeg!).toBeLessThan(face({ jaw: 92 }).features!.jawAngleDeg!);
  });
  it('classe la couleur des yeux', () => {
    expect(classifyIris(25, 8, 14)).toBe('brun foncé');
    expect(classifyIris(42, 10, 22)).toBe('marron');
    expect(classifyIris(50, -6, 18)).toBe('vert');
    expect(classifyIris(55, -3, -8)).toBe('bleu ou gris');
  });
});

describe('moteur v2', () => {
  it('garde la v1 intacte et ajoute ses propres raisons', () => {
    const m = face({ alar: 40 });
    const v1 = scoreFit(m, frame('Rectangulaire'));
    const v2 = scoreFitV2(m, frame('Rectangulaire'), profile());
    for (const r of v1.reasons) expect(v2.reasons.map((x) => x.text)).toContain(r.text);
  });
  it('pénalise les grands verres avec une forte correction', () => {
    const m = face();
    const big = frame('Oversize');
    expect(scoreFitV2(m, big, profile({ correction: 'forte' })).score).toBeLessThan(scoreFitV2(m, big, profile({ correction: 'aucune' })).score);
    expect(has(scoreFitV2(m, big, profile({ correction: 'forte' })), 'épais')).toBe(true);
  });
  it('suit la présence et la couleur demandées', () => {
    const m = face();
    expect(scoreFitV2(m, frame('Rond', 'Or', 'Métal'), profile({ style: 'discret' })).score).toBeGreaterThan(
      scoreFitV2(m, frame('Rond', 'Or', 'Métal'), profile({ style: 'affirme' })).score
    );
    expect(scoreFitV2(m, frame('Rectangulaire', 'Bleu'), profile({ colour: 'couleur' })).score).toBeGreaterThan(
      scoreFitV2(m, frame('Rectangulaire', 'Bleu'), profile({ colour: 'neutre' })).score
    );
  });
  it('les deux moteurs classent tout le catalogue', () => {
    const m = face();
    expect(rankGlasses(m, profile(), 'v1').length).toBe(rankGlasses(m, profile(), 'v2').length);
  });
});

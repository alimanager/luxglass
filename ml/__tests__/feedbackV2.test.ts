import { describe, expect, it } from 'vitest';
import { computeMetrics, skinFromRgb } from '../../src/lib/faceMetrics';
import { syntheticFace } from '../../src/__tests__/syntheticFace';
import { FACE_FEATURES } from '../feedback';
import { FACE_FEATURES_V2, createFeedbackEventV2, faceVectorV2, validateFeedbackV2 } from '../feedbackV2';

const metrics = computeMetrics(syntheticFace({ alar: 36 }), skinFromRgb(225, 185, 150));
const now = new Date('2026-11-29T10:12:00Z');

describe('avis version 2', () => {
  it('prolonge le vecteur v1 avec les nouvelles mesures', () => {
    const v = faceVectorV2(metrics).v;
    expect(v).toHaveLength(FACE_FEATURES_V2.length);
    expect(v.length).toBe(FACE_FEATURES.length + 5);
    expect(v[FACE_FEATURES.length + 1]).not.toBeNull();
  });
  it('crée un avis valide avec les préférences, jamais la correction', () => {
    const e = createFeedbackEventV2({
      templateId: 'aviateur', label: 'like', source: 'formes', metrics, consent: true, now,
      profile: { style: 'affirme', mood: 'confiant', colour: 'neutre', usage: 'vue', correction: 'forte' },
    })!;
    expect(validateFeedbackV2(e).ok).toBe(true);
    expect(JSON.stringify(e)).not.toContain('forte');
    expect(e.at).toBe('2026-11-29T10:00:00.000Z');
  });
  it('refuse sans consentement et refuse les clés inconnues', () => {
    expect(createFeedbackEventV2({ templateId: 'aviateur', label: 'like', source: 'formes', metrics, consent: false })).toBeNull();
    const e = createFeedbackEventV2({ templateId: 'aviateur', label: 'like', source: 'formes', metrics, consent: true, now })!;
    expect(validateFeedbackV2({ ...e, photo: 'x' }).ok).toBe(false);
    expect(validateFeedbackV2({ ...e, pref: { ...e.pref, correction: 'forte' } }).ok).toBe(false);
  });
});

/**
 * Feedback format, version 2. Version 1 (feedback.ts) is kept as is, so models trained on
 * either can be compared. Version 2 adds:
 * - face measurements: nose length and width, corner of the jaw, iris lightness and hue;
 * - the express questionnaire's preferences (wanted presence, impression, colour, use);
 * - the source "formes" (the shape explorer page).
 * The correction range is health data: it is never part of an event.
 */
import type { FaceMetrics, FaceShape } from '../src/lib/faceMetrics';
import type { Profile } from '../src/lib/recommendations';
import { FACE_FEATURES, FACE_SHAPES, LABELS, faceVector, type FaceVector, type FeedbackLabel } from './feedback';

export const FEEDBACK_VERSION_2 = 2 as const;

export const FACE_FEATURES_V2 = [
  ...FACE_FEATURES,
  { key: 'noseLengthRatio', digits: 3, range: [0.15, 0.6], doc: 'longueur du nez / longueur du visage' },
  { key: 'noseWidthRatio', digits: 3, range: [0.5, 1.8], doc: 'largeur des ailes du nez / écart des coins internes des yeux' },
  { key: 'jawAngleDeg', digits: 0, range: [90, 175], doc: 'angle de la mâchoire, degrés (entier)' },
  { key: 'irisL', digits: 0, range: [0, 100], doc: 'clarté de l’iris (L*, entier)' },
  { key: 'irisHueDeg', digits: 0, range: [-180, 180], doc: 'teinte de l’iris (angle a*b*, entier)' },
] as const;

export const SOURCES_V2 = ['apercu', 'essai', 'kit', 'formes'] as const;
export type FeedbackSourceV2 = (typeof SOURCES_V2)[number];

export const STYLES = ['discret', 'classique', 'affirme'] as const;
export const MOODS = ['confiant', 'créatif', 'intellectuel', 'professionnel', 'glamour', 'décontracté'] as const;
export const COLOURS = ['neutre', 'couleur'] as const;
export const USAGES = ['vue', 'soleil', 'lecture'] as const;

/** what the person asked for in the questionnaire; null when not answered */
export interface Preferences {
  style: (typeof STYLES)[number] | null;
  mood: (typeof MOODS)[number] | null;
  colour: (typeof COLOURS)[number] | null;
  usage: (typeof USAGES)[number] | null;
}

export interface FeedbackEventV2 {
  version: typeof FEEDBACK_VERSION_2;
  at: string;
  templateId: string;
  label: FeedbackLabel;
  source: FeedbackSourceV2;
  face: FaceVector;
  pref: Preferences;
  consent: true;
}

const round = (x: number, digits: number) => {
  const k = 10 ** digits;
  return Math.round(x * k) / k;
};

/** Face vector in FACE_FEATURES_V2 order: the 15 values of version 1, then the 5 new ones. */
export function faceVectorV2(m: FaceMetrics): FaceVector {
  const v1 = faceVector(m);
  const f = m.features;
  const iris = f?.iris;
  const extra: (number | undefined)[] = [
    f?.noseLengthRatio,
    f?.noseWidthRatio,
    f?.jawAngleDeg,
    iris?.L,
    iris ? (Math.atan2(iris.b, iris.a) * 180) / Math.PI : undefined,
  ];
  const specs = FACE_FEATURES_V2.slice(FACE_FEATURES.length);
  return {
    shape: v1.shape,
    v: [
      ...v1.v,
      ...extra.map((x, i) => {
        if (x === undefined || !Number.isFinite(x)) return null;
        const { range, digits } = specs[i];
        return round(Math.min(range[1], Math.max(range[0], x)), digits);
      }),
    ],
  };
}

export function preferences(p?: Partial<Profile>): Preferences {
  return {
    style: p?.style ?? null,
    mood: p?.mood ?? null,
    colour: p?.colour ?? null,
    usage: p?.usage ?? null,
  };
}

export function createFeedbackEventV2(input: {
  templateId: string;
  label: FeedbackLabel;
  source: FeedbackSourceV2;
  metrics: FaceMetrics;
  profile?: Partial<Profile>;
  consent: boolean;
  now?: Date;
}): FeedbackEventV2 | null {
  if (input.consent !== true) return null;
  const at = new Date(input.now ?? Date.now());
  at.setUTCMinutes(0, 0, 0);
  return {
    version: FEEDBACK_VERSION_2,
    at: at.toISOString(),
    templateId: input.templateId,
    label: input.label,
    source: input.source,
    face: faceVectorV2(input.metrics),
    pref: preferences(input.profile),
    consent: true,
  };
}

const KEYS = ['version', 'at', 'templateId', 'label', 'source', 'face', 'pref', 'consent'];
const ISO_HOUR = /^\d{4}-\d{2}-\d{2}T\d{2}:00:00(\.000)?Z$/;
const TEMPLATE_ID = /^[a-z0-9][a-z0-9-]{0,63}$/;
const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);

export type ValidationV2 = { ok: true; event: FeedbackEventV2 } | { ok: false; errors: string[] };

/** Strict validation, like version 1: unknown keys anywhere are rejected. */
export function validateFeedbackV2(x: unknown, knownTemplateIds?: ReadonlySet<string>): ValidationV2 {
  const errors: string[] = [];
  if (!isObject(x)) return { ok: false, errors: ['event: objet attendu'] };
  for (const k of Object.keys(x)) if (!KEYS.includes(k)) errors.push(`clé inconnue : ${k}`);
  if (x.version !== FEEDBACK_VERSION_2) errors.push('version : 2 attendu');
  if (typeof x.at !== 'string' || !ISO_HOUR.test(x.at) || Number.isNaN(Date.parse(x.at))) errors.push('at : date ISO arrondie à l’heure attendue');
  if (typeof x.templateId !== 'string' || !TEMPLATE_ID.test(x.templateId)) errors.push('templateId : identifiant invalide');
  else if (knownTemplateIds && !knownTemplateIds.has(x.templateId)) errors.push(`templateId : gabarit inconnu (${x.templateId})`);
  if (!LABELS.includes(x.label as FeedbackLabel)) errors.push('label : like | dislike');
  if (!SOURCES_V2.includes(x.source as FeedbackSourceV2)) errors.push(`source : ${SOURCES_V2.join(' | ')}`);
  if (x.consent !== true) errors.push('consent : true obligatoire');

  const face = x.face;
  if (!isObject(face)) errors.push('face : objet attendu');
  else {
    for (const k of Object.keys(face)) if (k !== 'shape' && k !== 'v') errors.push(`face : clé inconnue ${k}`);
    if (!FACE_SHAPES.includes(face.shape as FaceShape)) errors.push('face.shape : forme inconnue');
    if (!Array.isArray(face.v) || face.v.length !== FACE_FEATURES_V2.length) errors.push(`face.v : ${FACE_FEATURES_V2.length} valeurs attendues`);
    else
      face.v.forEach((val, i) => {
        if (val === null) return;
        const { key, range } = FACE_FEATURES_V2[i];
        if (typeof val !== 'number' || !Number.isFinite(val)) errors.push(`face.v[${i}] (${key}) : nombre ou null attendu`);
        else if (val < range[0] || val > range[1]) errors.push(`face.v[${i}] (${key}) : hors plage ${range[0]}–${range[1]}`);
      });
  }

  const pref = x.pref;
  if (!isObject(pref)) errors.push('pref : objet attendu');
  else {
    const allowed: Record<string, readonly string[]> = { style: STYLES, mood: MOODS, colour: COLOURS, usage: USAGES };
    for (const k of Object.keys(pref)) if (!(k in allowed)) errors.push(`pref : clé inconnue ${k}`);
    for (const [k, values] of Object.entries(allowed)) {
      const v = pref[k];
      if (v !== null && !values.includes(v as string)) errors.push(`pref.${k} : valeur inconnue`);
    }
  }
  return errors.length ? { ok: false, errors } : { ok: true, event: x as unknown as FeedbackEventV2 };
}

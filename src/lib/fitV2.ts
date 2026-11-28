import type { FaceMetrics } from './faceMetrics';
import type { Profile } from './recommendations';
import { frameTraits, scoreFit, type Fit, type FitInput } from './fit';

/**
 * Recommendation engine, version 2. Version 1 (fit.ts) is kept untouched so both can be
 * compared on the same faces (/labo). Version 2 = all of version 1, plus:
 * the nose (length, width), the corner of the jaw, the iris colour, and the express
 * questionnaire (use, wanted impression, colour, presence, correction range).
 */

export type Engine = 'v1' | 'v2';

const COLOURED = ['Bleu', 'Bordeaux'];
const WARM_EYES = ['Écaille', 'Havane', 'Or', 'Marron', 'Noir/Or'];
const COOL_EYES = ['Bleu', 'Noir', 'Noir Mat'];

const PRESENCE: Record<Profile['style'], number> = { discret: 0.15, classique: 0.45, affirme: 0.85 };

const MOOD_STYLES: Record<NonNullable<Profile['mood']>, string[]> = {
  confiant: ['Carré', 'Browline', 'Aviateur', 'Rectangulaire'],
  créatif: ['Géométrique', 'Rond', 'Oversize', 'Papillon'],
  intellectuel: ['Rond', 'Pilot', 'Browline'],
  professionnel: ['Rectangulaire', 'Browline', 'Carré'],
  glamour: ['Cat-eye', 'Papillon', 'Oversize'],
  décontracté: ['Aviateur', 'Aviateur Moderne', 'Pilot', 'Rond'],
};

export function scoreFitV2(m: FaceMetrics, frame: FitInput & { style?: string }, profile?: Profile): Fit {
  const base = scoreFit(m, frame);
  const reasons = [...base.reasons];
  const add = (delta: number, text: string) => reasons.push({ delta, text });
  const t = frameTraits(frame.spec);
  const f = m.features;
  const pads = frame.spec.kind === 'metal' || frame.spec.kind === 'browline';

  if (f?.noseWidth === 'large') {
    if (frame.spec.bridge >= 20) add(4, 'Son pont large se pose bien sur un nez large.');
    else if (frame.spec.bridge <= 17 && !pads) add(-5, 'Son pont étroit serrera un nez large.');
  } else if (f?.noseWidth === 'fin') {
    if (pads) add(4, 'Ses plaquettes réglables tiennent bien sur un nez fin.');
    else if (frame.spec.bridge >= 21) add(-4, 'Un pont large en acétate glissera sur un nez fin.');
  }
  if (f?.noseLength === 'long' && frame.spec.doubleBridge) add(3, 'Le double pont raccourcit visuellement un nez long.');
  if (f?.noseLength === 'court') {
    if (frame.spec.doubleBridge) add(-4, 'Un double pont allonge le bas du nez et écrase un nez court.');
    else if (!pads) add(2, 'Un pont haut dégage un nez court.');
  }
  if (f?.jawLine === 'anguleuse' && t.angularity <= 0.3) add(4, 'Ses courbes adoucissent l’angle de ta mâchoire.');
  if (f?.jawLine === 'douce' && t.angularity >= 0.6) add(3, 'Ses angles structurent une mâchoire douce.');
  if (f?.iris) {
    const c = f.iris.colour;
    if ((c === 'marron' || c === 'noisette' || c === 'brun foncé') && WARM_EYES.includes(frame.color)) add(3, 'Sa teinte reprend la chaleur de tes yeux.');
    if (c === 'bleu ou gris' && COOL_EYES.includes(frame.color)) add(3, 'Sa teinte fait ressortir tes yeux clairs.');
    if (c === 'vert' && (frame.color === 'Écaille' || frame.color === 'Bordeaux' || frame.color === 'Havane')) add(3, 'Écaille et bordeaux font ressortir des yeux verts.');
  }

  if (profile) {
    const want = PRESENCE[profile.style];
    const gap = Math.abs(want - t.boldness);
    if (gap <= 0.2) add(5, 'Elle a la présence que tu recherches.');
    else if (gap > 0.45) add(-5, want > t.boldness ? 'Plus discrète que ce que tu recherches.' : 'Plus marquée que ce que tu recherches.');

    if (profile.mood && frame.style && MOOD_STYLES[profile.mood].includes(frame.style)) {
      add(5, `Sa forme donne l’impression que tu cherches : ${profile.mood}.`);
    }
    if (profile.colour === 'couleur' && COLOURED.includes(frame.color)) add(4, 'Une vraie couleur, comme tu le souhaites.');
    if (profile.colour === 'neutre' && COLOURED.includes(frame.color)) add(-4, 'Une couleur marquée, alors que tu préfères le neutre.');

    if (profile.correction === 'forte') {
      if (frame.spec.lens.w > 52) add(-8, 'Avec une forte correction, ces grands verres seraient épais sur les bords.');
      else if (frame.spec.lens.w <= 49 && frame.spec.kind !== 'metal') add(4, 'Des verres petits et un cerclage acétate masquent l’épaisseur d’une forte correction.');
    } else if (profile.correction === 'moyenne' && frame.spec.lens.w > 55) {
      add(-4, 'Des verres très grands s’épaississent avec ta correction.');
    }
    if (profile.usage === 'soleil' && frame.style && ['Aviateur', 'Aviateur Moderne', 'Oversize', 'Papillon', 'Cat-eye'].includes(frame.style)) {
      add(4, 'Une forme taillée pour le soleil.');
    }
    if (profile.usage === 'lecture' && frame.spec.lens.h > 46) add(-3, 'Pour lire, des verres moins hauts suffisent.');
  }

  const score = Math.max(0, Math.min(100, Math.round(50 + reasons.reduce((s, r) => s + r.delta, 0))));
  return { score, reasons: reasons.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta)) };
}

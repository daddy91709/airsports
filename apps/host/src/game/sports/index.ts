import type { MinigameId } from '@airsports/protocol';
import { airhockey } from './airhockey.js';
import { archery } from './archery.js';
import { baseball } from './baseball.js';
import { basketball } from './basketball.js';
import { bowling } from './bowling.js';
import { boxing } from './boxing.js';
import { chambara } from './chambara.js';
import { chefflip } from './chefflip.js';
import { clayshooting } from './clayshooting.js';
import { cornhole } from './cornhole.js';
import { curling } from './curling.js';
import { darts } from './darts.js';
import { dogfight } from './dogfight.js';
import { frisbee } from './frisbee.js';
import { golf } from './golf.js';
import { jetski } from './jetski.js';
import { pingpong } from './pingpong.js';
import { rafting } from './rafting.js';
import { shuffleboard } from './shuffleboard.js';
import { sumo } from './sumo.js';
import { tennis } from './tennis.js';
import type { SportAdapter } from './types.js';

export const SPORTS: { readonly [K in MinigameId]: SportAdapter<K> } = {
  bowling,
  darts,
  golf,
  archery,
  basketball,
  chambara,
  baseball,
  curling,
  frisbee,
  boxing,
  pingpong,
  shuffleboard,
  airhockey,
  tennis,
  clayshooting,
  cornhole,
  dogfight,
  chefflip,
  rafting,
  sumo,
  jetski,
};

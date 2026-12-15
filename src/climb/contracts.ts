import type { RunFrame } from './Run';

export const CLIMB_SOCKET = '/api/climb/socket';
export const CLIMB_JUMP_PATH = '/api/teams/climb/jump';
export const CLIMB_FRAME_MS = 50;

export const DROP_LABELS = {
  speeder: 'Speeder',
  bruiser: 'Bruiser',
  tourbus: 'Tour bus',
  tank: 'Tank',
  bus: 'City bus',
  barrel: 'Barrel drop',
  boulder: 'Boulder roll',
  hauler: 'Heavy hauler',
  meteor: 'Meteor strike',
} as const;
export type DropKind = keyof typeof DROP_LABELS;

export const CLIMB_GIFTS = [
  {
    id: '7934',
    name: 'Heart Me',
    label: '100 speeders',
    effect: 'speeder',
    units: 100,
    icon: '7934',
  },
  {
    id: '5487',
    name: 'Finger Heart',
    label: '15 bruisers',
    effect: 'bruiser',
    units: 15,
    icon: '5487',
  },
  { id: '5655', name: 'Rose', label: '30 tour buses', effect: 'tourbus', units: 30, icon: '5655' },
  { id: '5658', name: 'Perfume', label: '50 tanks', effect: 'tank', units: 50, icon: '5658' },
  { id: '5879', name: 'Doughnut', label: '150 trucks', effect: 'hauler', units: 150, icon: '5879' },
  { id: '6104', name: 'Cap', label: '200 buses', effect: 'bus', units: 200, icon: '6104' },
] as const satisfies readonly {
  id: string;
  name: string;
  label: string;
  effect: DropKind;
  units: number;
  icon: string;
}[];

export type AudienceAction = {
  effect: DropKind | 'boost';
  name: string;
  avatar?: string;
  count?: number;
  giftSeries?: string;
};

export const JOHNNY_LINES = {
  hit: ['Ow!', 'Hey!'],
  hardHit: ['Ow! My knee!', 'Dude! Right in the face!'],
  dodge: ['Missed me!', 'Ha! Nice try!'],
  crowd: ["Guys! You're all in on this, huh?"],
  giftHit: ['Yo! Who threw that?'],
  summit: ["Made it! Okay, don't wobble."],
  summitLost: ['Aw, man! I was right there!'],
  win: ['We did it! High five!'],
} as const;
export type JohnnyCue = keyof typeof JOHNNY_LINES;

export function johnnyClip(cue: JohnnyCue, take: number) {
  return take === 0 ? cue : `${cue}-${take + 1}`;
}

export type ClimbStateMessage = { type: 'state'; frame: RunFrame; action?: AudienceAction };
export type ClimbMessage =
  | { type: 'status'; live: boolean }
  | { type: 'action'; action: AudienceAction }
  | { type: 'reaction'; cue: 'crowd' }
  | ClimbStateMessage;

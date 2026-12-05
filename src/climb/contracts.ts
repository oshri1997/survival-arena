export const CLIMB_SOCKET = '/api/climb/socket';

export const DROP_LABELS = {
  barrel: 'Barrel drop',
  boulder: 'Boulder roll',
  hauler: 'Heavy hauler',
  meteor: 'Meteor strike',
} as const;
export type DropKind = keyof typeof DROP_LABELS;

export const CLIMB_GIFTS = [
  { id: '5655', name: 'Rose', label: 'Barrel drop', effect: 'barrel' },
  { id: '5879', name: 'Doughnut', label: 'Heavy hauler', effect: 'hauler' },
  { id: '11046', name: 'Galaxy', label: 'Meteor strike', effect: 'meteor' },
] as const satisfies readonly {
  id: string;
  name: string;
  label: string;
  effect: DropKind;
}[];

export type AudienceAction = {
  effect: DropKind | 'boost';
  name: string;
  avatar?: string;
  count?: number;
};

export type ClimbMessage =
  { type: 'status'; live: boolean } | { type: 'action'; action: AudienceAction };

import { describe, expect, it } from 'vitest';
import { controllerNote, groupLabel, peopleLabel } from './bookingLabels';

describe('groupLabel', () => {
  it('says how many PCs a cabin booking needs', () => {
    expect(groupLabel({ seatsCount: 1, playersCount: 5, isRoom: true })).toBe('Cabin · 5 PCs');
    expect(groupLabel({ seatsCount: 1, playersCount: 1, isRoom: true })).toBe('Cabin · 1 PC');
  });
  it('falls back to one PC when a cabin booking has no group size', () => {
    expect(groupLabel({ isRoom: true })).toBe('Cabin · 1 PC');
  });
  it('says when friends share one console', () => {
    expect(groupLabel({ seatsCount: 1, playersCount: 4 })).toBe('4 players sharing 1 console');
  });
  it('says how many machines when each player has their own', () => {
    expect(groupLabel({ seatsCount: 3, playersCount: 3 })).toBe('3 machines');
    expect(groupLabel({ seatsCount: 3 })).toBe('3 machines');
  });
  it('says nothing for one player on one machine', () => {
    expect(groupLabel({ seatsCount: 1, playersCount: 1 })).toBeNull();
    expect(groupLabel({})).toBeNull();
  });
});

describe('peopleLabel', () => {
  it('always says how many people a booking is for', () => {
    expect(peopleLabel({ seatsCount: 2, playersCount: 2 })).toBe('2 players, 2 setups');
    expect(peopleLabel({ seatsCount: 1, playersCount: 1 })).toBe('1 player');
    expect(peopleLabel({})).toBe('1 player');
    expect(peopleLabel({ seatsCount: 1, playersCount: 3 })).toBe('3 players sharing 1 console');
    expect(peopleLabel({ seatsCount: 1, playersCount: 5, isRoom: true })).toBe('Cabin · 5 PCs');
  });
});

describe('controllerNote', () => {
  it('tells 2 or more console players they can ask for controllers', () => {
    expect(controllerNote({ seatsCount: 2, playersCount: 2, isConsole: true })).toContain('Ask the café for 2 controllers');
    expect(controllerNote({ seatsCount: 1, playersCount: 3, isConsole: true })).toContain('extra controllers');
  });
  it('says nothing for one player, PCs or cabins', () => {
    expect(controllerNote({ seatsCount: 1, playersCount: 1, isConsole: true })).toBeNull();
    expect(controllerNote({ seatsCount: 2, playersCount: 2, isConsole: false })).toBeNull();
    expect(controllerNote({ seatsCount: 1, playersCount: 4, isConsole: true, isRoom: true })).toBeNull();
  });
});

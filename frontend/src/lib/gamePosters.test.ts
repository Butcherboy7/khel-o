import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PRESET_GAMES_BY_PLATFORM } from '@/constants/games';
import { UPCOMING_GAMES } from '@/constants/upcomingGames';
import { GAME_ART, gameArtFor } from './gameArt';
import { popularGames } from './gameSearch';

describe('game posters', () => {
  it('every game an owner can pick, and every upcoming game, has a poster', () => {
    for (const g of [...Object.values(PRESET_GAMES_BY_PLATFORM).flat(), ...UPCOMING_GAMES.map((u) => u.name)]) expect(gameArtFor(g), g).toBeTruthy();
  });
  it('every poster file exists', () => {
    for (const f of Object.values(GAME_ART)) expect(existsSync(join(__dirname, '../../public', f)), f).toBe(true);
  });
  it('a numbered game never gets another number', () => {
    expect(gameArtFor('Mortal Kombat 11')).toBe('/games/mortalkombat11.jpg');
    expect(gameArtFor('God of War Laufey')).toBe('/games/godofwarlaufey.jpg');
    expect(gameArtFor('Forza Horizon 6')).toBe('/games/forzahorizon6.jpg');
    expect(gameArtFor('EA Sports FC 26')).toBe('/games/eafc26.jpg');
  });
  it('counts bookable cafés once per game, whatever the spelling', () => {
    const c = (id: string, games: string[], isLeadListing = false) => ({ id, name: id, city: 'Hyderabad', games, isLeadListing });
    expect(popularGames([c('a', ['GTA V', 'GTA 5', 'Tekken 8']), c('b', ['GTA5', 'GTA 6']), c('d', ['Tekken 8'], true)])).toEqual([
      { game: 'GTA 6', count: 1 }, { game: 'GTA 5', count: 2 }, { game: 'Tekken 8', count: 1 },
    ]);
  });
});

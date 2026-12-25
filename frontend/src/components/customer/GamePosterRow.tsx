'use client';

import { useMemo } from 'react';
import { ScrollRow } from '@/components/ui/ScrollRow';
import { trackAction } from '@/lib/api/analyticsEvents';
import { gameArtFor } from '@/lib/gameArt';
import { popularGames, type GameCafe } from '@/lib/gameSearch';

/** Games you can play right now, as posters: only what bookable cafés list, most cafés first. Tapping one searches it. */
export function GamePosterRow({ cafes, onPick }: { cafes: GameCafe[] | undefined; onPick: (game: string) => void }) {
  const games = useMemo(() => popularGames(cafes ?? []).filter((g) => gameArtFor(g.game)).slice(0, 16), [cafes]);
  if (cafes && games.length < 3) return null;
  return (
    <section className="flex flex-col gap-3" aria-label="Browse by game">
      <h2 className="font-heading text-h3 font-bold text-text-primary">Browse by game</h2>
      {!cafes ? (
        <div className="h-[193px]" aria-hidden />
      ) : (
        <ScrollRow label="Games you can play">
          {games.map((g) => (
            <button
              key={g.game}
              type="button"
              onClick={() => { trackAction('explore_game_tap', { game: g.game }); onPick(g.game); }}
              className="group flex w-[104px] flex-none snap-start flex-col text-left focus-visible:outline-none"
            >
              <span className="relative block aspect-[3/4] w-full overflow-hidden rounded-2xl border border-black/10 bg-surface shadow-card group-focus-visible:ring-2 group-focus-visible:ring-primary">
                {/* eslint-disable-next-line @next/next/no-img-element -- small static posters from /public */}
                <img src={gameArtFor(g.game)!} alt="" loading="lazy" decoding="async" className="absolute inset-0 h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.04]" />
              </span>
              <span className="mt-1.5 truncate text-caption font-bold text-text-primary">{g.game}</span>
              <span className="text-[12px] text-text-secondary">{g.count} {g.count === 1 ? 'café' : 'cafés'}</span>
            </button>
          ))}
        </ScrollRow>
      )}
    </section>
  );
}

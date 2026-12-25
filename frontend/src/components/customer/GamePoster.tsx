import { gameArtFor, isGta6, posterColors } from '@/lib/gameArt';
import { PlatformIcon } from '@/components/icons/PlatformIcons';

/**
 * One game as a portrait poster. Uses cleared artwork when there is some (lib/gameArt.ts), otherwise an original
 * generated poster: a dark gradient from the game's name with the name set large. Every poster is the same size.
 */
export function GamePoster({ game, platform }: { game: string; platform: string }) {
  const art = gameArtFor(game);
  const { from, to } = posterColors(game);
  const ready = isGta6(game);
  return (
    <li className="flex w-[104px] flex-none snap-start flex-col gap-1.5">
      <div
        className={`relative aspect-[3/4] w-full overflow-hidden rounded-2xl shadow-card ${ready ? '' : 'border border-black/10'}`}
        style={art ? undefined : { backgroundImage: `linear-gradient(155deg, ${from}, ${to})` }}
      >
        {art ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={art} alt="" className="absolute inset-0 h-full w-full object-cover" loading="lazy" decoding="async" />
        ) : (
          <span aria-hidden className="absolute inset-0 flex items-center justify-center p-2 text-center font-heading text-[15px] font-extrabold uppercase leading-[1.1] tracking-tight text-white [overflow-wrap:anywhere]">
            {game}
          </span>
        )}
        {ready && (
          <>
            <span aria-hidden className="absolute inset-0 rounded-2xl border-2 border-primary" />
            <span className="absolute inset-x-0 bottom-0 bg-primary py-1 text-center text-[10.5px] font-bold uppercase tracking-wide text-white">Ready to play</span>
          </>
        )}
      </div>
      <span className="flex min-w-0 items-center gap-1 text-caption font-semibold text-text-primary" title={game}>
        <PlatformIcon platform={platform} className="h-3.5 w-3.5 flex-none text-text-secondary" />
        <span className="truncate">{game}</span>
      </span>
    </li>
  );
}

import { Icon } from './icons';
import { timeAgo, tidyGurmukhi } from './common';
import { useStore } from './store';

export function Home() {
  const { router, personal } = useStore();
  const place = personal.place;
  const heard = personal.heard?.[0];
  return (
    <div className="scroll">
      <div className="page center home">
        <div className="brand"><img src="/icon.svg" width="48" height="48" alt=""/><span className="g" lang="pa-Guru">ਸ਼ਬਦ ਸੋਝੀ</span>Shabad Sojhi</div>
        <button className="ring" onClick={() => router.push({ name: 'listen' })} aria-label="Listen, to find the Shabad being sung or recited">
          <Icon name="mic" size={40} />
          <b>Listen</b>
        </button>
        <p className="muted small">Hold the phone towards the keertan, or recite a line yourself</p>
        <button className="field" onClick={() => router.push({ name: 'search' })}>
          <Icon name="search" /><span>Search Gurbani</span>
        </button>
        <div className="homeblock">
          <span className="lab">{place ? place.fraction>=.999?'Read again':'Continue reading' : 'Begin reading'}</span>
          <span className="g" lang="pa-Guru">{place ? tidyGurmukhi(place.title) : 'ਜਪੁਜੀ ਸਾਹਿਬ'}</span>
          <span className="meta">{place ? [place.subtitle, place.fraction > 0.01 ? `${Math.round(place.fraction * 100)}% read` : ''].filter(Boolean).join(' · ') : 'Jap Ji Sahib'}</span>
          <button
            className="pbtn"
            onClick={() => place
              ? router.push({ name: 'reader', kind: place.kind, id: place.id, lineId: place.fraction>=.999?null:place.lineId })
              : router.push({ name: 'reader', kind: 'bani', id: 'bani:banidb:2' })}
          >
            {place ? place.fraction>=.999?'Start again':'Continue' : 'Open'}
          </button>
        </div>
        {heard && (
          <button className="homeblock" onClick={() => router.push({ name: 'heard', unitId: heard.textUnitId, lineId: heard.lineId, heardText: heard.heardText })}>
            <span className="lab">Last heard · {timeAgo(heard.at)}</span>
            <span className="g" lang="pa-Guru">{tidyGurmukhi(heard.gurmukhi)}</span>
            <span className="meta">{heard.where}</span>
          </button>
        )}
      </div>
    </div>
  );
}

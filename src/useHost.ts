import { useEffect, useState } from 'react';
import { listHosts } from './store/hosts';
import { Host } from './types';

/** undefined while loading, null if no paired host has this id (deep link, stale history, removed host). */
export function useHost(id: string | undefined): Host | null | undefined {
  const [found, setFound] = useState<{ id: string | undefined; host: Host | null }>();
  useEffect(() => {
    let live = true;
    listHosts()
      .then(hs => { if (live) setFound({ id, host: hs.find(h => h.id === id) ?? null }); })
      .catch(() => { if (live) setFound({ id, host: null }); });
    return () => { live = false; };
  }, [id]);
  return found && found.id === id ? found.host : undefined; // stale result for a previous id reads as loading
}

import { api, posterUrl } from '../api.js';

function avatarHtml(person) {
  const initial = (person.name || '?').charAt(0).toUpperCase();
  return person.picture_url ? `<img src="${person.picture_url}" alt="" />` : initial;
}

function watchWithHtml(members) {
  if (!members.length) return '';
  return `
    <span class="watch-with-trigger-avatars">${members
      .map(
        (m) => `
          <span class="avatar${m.status === 'pending' ? ' pending' : ''}" title="${
            m.name || 'Unnamed user'
          }${m.status === 'pending' ? ' (invited)' : ''}">${avatarHtml(m)}</span>
        `
      )
      .join('')}</span>
  `;
}

function formatDate(iso) {
  const d = new Date(iso + 'T00:00:00');
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

// Calendar-day difference, not a 24h-multiple — "tomorrow" should mean
// tomorrow's date, not "less than 48 hours from now".
function daysUntil(iso) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const target = new Date(iso + 'T00:00:00');
  return Math.round((target - today) / 86400000);
}

function daysAwayLabel(iso) {
  const days = daysUntil(iso);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  return `In ${days} days`;
}

function showRow(show) {
  const next = show.next_episode;
  const upcoming = show.upcoming_episode;
  // Caught up on aired episodes, but something's airing soon — that's why
  // this show made the list at all (see the backend filter).
  const airingSoon = !next && upcoming;

  const ep = next || upcoming;
  const dateLabel = next ? formatDate(ep.air_date) : `Airs ${formatDate(ep.air_date)}`;

  return `
    <div class="watchlist-row wtw-row" data-id="${show.tmdb_id}">
      ${show.poster_path ? `<img src="${posterUrl(show.poster_path, 'w92')}" alt="${show.name}" />` : ''}
      <div class="info">
        <div class="show-name">${show.name}</div>
        <div class="progress">S${ep.season_number}E${ep.episode_number} · ${ep.name || ''} <span class="wtw-date">${dateLabel}</span></div>
      </div>
      ${watchWithHtml(show.watch_with || [])}
      <div class="wtw-actions">
        ${
          airingSoon
            ? `<span class="wtw-badge wtw-badge-zero">${daysAwayLabel(upcoming.air_date)}</span>`
            : `<span class="wtw-badge">${show.available_count} available</span>
               <input
                 type="checkbox"
                 class="watched-circle"
                 data-show="${show.tmdb_id}"
                 data-season="${next.season_number}"
                 data-episode="${next.episode_number}"
                 aria-label="Mark ${show.name} season ${next.season_number} episode ${next.episode_number} watched"
               />`
        }
      </div>
    </div>
  `;
}

// The last list this browser saw, so reopening the app paints instantly
// instead of waiting on the server's TMDB sync. Cleared on logout.
export const WTW_SNAPSHOT_KEY = 'tvtrkr:whattowatch';

function readSnapshot() {
  try {
    return JSON.parse(localStorage.getItem(WTW_SNAPSHOT_KEY));
  } catch {
    return null;
  }
}

function saveSnapshot(data) {
  try {
    localStorage.setItem(WTW_SNAPSHOT_KEY, JSON.stringify(data));
  } catch {
    // Storage unavailable (private mode, quota) — just skip the snapshot.
  }
}

function renderList(view, { total, shows }) {
  if (total === 0) {
    view.innerHTML = `
      <h2 class="section-title">What to Watch</h2>
      <p class="empty">You haven't added any shows yet. Find some in Discover.</p>
    `;
    return;
  }

  if (shows.length === 0) {
    view.innerHTML = `
      <h2 class="section-title">What to Watch</h2>
      <p class="empty">You're all caught up. Nothing new to watch right now.</p>
    `;
    return;
  }

  view.innerHTML = `
    <h2 class="section-title">What to Watch</h2>
    <div id="list">${shows.map(showRow).join('')}</div>
  `;

  const list = view.querySelector('#list');

  list.addEventListener('click', (e) => {
    if (e.target.closest('.watched-circle')) return;
    const row = e.target.closest('.wtw-row');
    if (row) window.location.hash = `#/show/${row.dataset.id}`;
  });

  list.addEventListener('change', async (e) => {
    const checkbox = e.target.closest('.watched-circle');
    if (!checkbox) return;

    const showId = Number(checkbox.dataset.show);
    const season = Number(checkbox.dataset.season);
    const episode = Number(checkbox.dataset.episode);

    checkbox.disabled = true;
    try {
      await api.markWatched(showId, season, episode);
      // The show's next episode/available count changed. The episode cache
      // is already current, so skip the TMDB sync and repaint right away
      // (and invalidate any in-flight synced refresh, which predates this).
      const data = await api.getWhatToWatch({ sync: false });
      saveSnapshot(data);
      view._wtwToken = {};
      renderList(view, data);
    } catch (err) {
      checkbox.disabled = false;
      alert(err.message || 'Failed to update watched status.');
    }
  });
}

// Paints straight away from this browser's last snapshot (if any), then
// repaints from progressively fresher sources: the server's local episode
// cache (fast — picks up watches made elsewhere), then a full request that
// first re-syncs episodes from TMDB (slow when the sync is due). Each
// repaint only happens if the data changed and the user is still here.
export async function renderWhatToWatch(view) {
  // Identifies this render so a slow refresh landing after the user has
  // navigated away (or re-rendered) doesn't clobber the current page.
  const token = {};
  view._wtwToken = token;
  const stillHere = () => view._wtwToken === token && /^#?\/?(whattowatch)?$/.test(window.location.hash);

  let shown = readSnapshot();
  if (shown) {
    renderList(view, shown);
  } else {
    view.innerHTML = '<p class="loading">Loading what to watch…</p>';
  }

  for (const sync of [false, true]) {
    let data;
    try {
      data = await api.getWhatToWatch({ sync });
    } catch (err) {
      // Nothing on screen yet, or the session expired: let the router
      // show the error / bounce to login. Otherwise keep what's showing.
      if (!shown || err.status === 401) throw err;
      return;
    }
    saveSnapshot(data);
    if (!stillHere()) return;
    if (JSON.stringify(data) !== JSON.stringify(shown)) {
      renderList(view, data);
      shown = data;
    }
  }
}

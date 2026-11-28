import { api, posterUrl, readSnapshot, saveSnapshot, startSyncIndicator, stopSyncIndicator } from '../api.js';

const PAGE_SIZE = 20;

function formatDate(iso) {
  const d = new Date(iso + 'T00:00:00');
  return d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
}

function cursorOf(item) {
  return {
    air_date: item.air_date,
    show_id: item.show_id,
    season_number: item.season_number,
    episode_number: item.episode_number,
  };
}

function episodeRow(item) {
  return `
    <div class="calendar-row ${item.watched ? 'watched' : ''}" data-id="${item.show_id}">
      ${item.poster_path ? `<img src="${posterUrl(item.poster_path, 'w92')}" alt="${item.show_name}" />` : ''}
      <div class="calendar-row-info">
        <div class="date">${formatDate(item.air_date)}</div>
        <div class="show-name">${item.show_name}</div>
        <div class="ep-info">S${item.season_number}E${item.episode_number} · ${item.episode_name || ''}</div>
      </div>
      ${
        item.aired
          ? `<input
              type="checkbox"
              class="watched-circle"
              data-show="${item.show_id}"
              data-season="${item.season_number}"
              data-episode="${item.episode_number}"
              ${item.watched ? 'checked' : ''}
              aria-label="Mark ${item.show_name} season ${item.season_number} episode ${item.episode_number} watched"
            />`
          : ''
      }
    </div>
  `;
}

// Paints the calendar's first page in each direction and wires up infinite
// scroll and checkboxes. Returns a handle the caller uses to decide whether
// a later refresh may safely repaint (see renderCalendar), or null for the
// empty state.
function renderTimeline(view, { recent, upcoming }) {
  if (recent.length === 0 && upcoming.length === 0) {
    view.innerHTML = `
      <h2 class="section-title">Calendar</h2>
      <p class="empty">No episodes to show yet. Add shows to My Shows to see recent and upcoming air dates here.</p>
    `;
    return null;
  }

  // Set once the user toggles a checkbox: a refresh already in flight may
  // predate that toggle, so it must not repaint over it.
  const handle = { touched: false, observer: null };

  view.innerHTML = `
    <h2 class="section-title">Calendar</h2>
    <div class="calendar-list" id="calendar-list">
      <div class="calendar-sentinel" data-sentinel="top"></div>
      ${recent.map(episodeRow).join('')}
      <div class="calendar-today-marker" data-today-marker><span>Upcoming</span></div>
      ${upcoming.map(episodeRow).join('')}
      <div class="calendar-sentinel" data-sentinel="bottom"></div>
    </div>
  `;

  const listEl = view.querySelector('#calendar-list');
  const topSentinel = listEl.querySelector('[data-sentinel="top"]');
  const bottomSentinel = listEl.querySelector('[data-sentinel="bottom"]');
  const todayMarker = listEl.querySelector('[data-today-marker]');

  // Only a full page implies there might be more in that direction — a
  // short/empty initial page means we've already hit the edge of the data.
  let oldestCursor = recent.length === PAGE_SIZE ? cursorOf(recent[0]) : null;
  let newestCursor = upcoming.length === PAGE_SIZE ? cursorOf(upcoming[upcoming.length - 1]) : null;
  let loadingBefore = false;
  let loadingAfter = false;

  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        if (entry.target === topSentinel) loadMore('before');
        if (entry.target === bottomSentinel) loadMore('after');
      }
    },
    { rootMargin: '600px 0px' }
  );
  handle.observer = observer;

  async function loadMore(dir) {
    const isBefore = dir === 'before';
    if (isBefore ? loadingBefore || !oldestCursor : loadingAfter || !newestCursor) {
      return;
    }
    if (isBefore) loadingBefore = true;
    else loadingAfter = true;

    let episodes = [];
    try {
      const res = await api.getCalendarPage(dir, isBefore ? oldestCursor : newestCursor, PAGE_SIZE);
      episodes = res.episodes;
    } catch (err) {
      // Leave the cursor as-is so a later scroll can retry.
    }

    if (episodes.length === 0) {
      if (isBefore) {
        oldestCursor = null;
        observer.unobserve(topSentinel);
      } else {
        newestCursor = null;
        observer.unobserve(bottomSentinel);
      }
    } else {
      const html = episodes.map(episodeRow).join('');
      if (isBefore) {
        // Prepending shifts everything below it down; hold the viewport
        // steady by scrolling by exactly the height we just added.
        const previousHeight = document.documentElement.scrollHeight;
        topSentinel.insertAdjacentHTML('afterend', html);
        window.scrollBy(0, document.documentElement.scrollHeight - previousHeight);
        oldestCursor = cursorOf(episodes[0]);
      } else {
        bottomSentinel.insertAdjacentHTML('beforebegin', html);
        newestCursor = cursorOf(episodes[episodes.length - 1]);
      }

      if (episodes.length < PAGE_SIZE) {
        if (isBefore) {
          oldestCursor = null;
          observer.unobserve(topSentinel);
        } else {
          newestCursor = null;
          observer.unobserve(bottomSentinel);
        }
      }
    }

    if (isBefore) loadingBefore = false;
    else loadingAfter = false;
  }

  if (oldestCursor) observer.observe(topSentinel);
  if (newestCursor) observer.observe(bottomSentinel);

  listEl.addEventListener('click', (e) => {
    if (e.target.closest('.watched-circle')) return;
    const row = e.target.closest('.calendar-row');
    if (row) window.location.hash = `#/show/${row.dataset.id}`;
  });

  listEl.addEventListener('change', async (e) => {
    const checkbox = e.target.closest('.watched-circle');
    if (!checkbox) return;

    const showId = Number(checkbox.dataset.show);
    const season = Number(checkbox.dataset.season);
    const episode = Number(checkbox.dataset.episode);
    const row = checkbox.closest('.calendar-row');
    const checked = checkbox.checked;
    handle.touched = true;

    checkbox.disabled = true;
    try {
      if (checked) {
        await api.markWatched(showId, season, episode);
      } else {
        await api.unmarkWatched(showId, season, episode);
      }
      row.classList.toggle('watched', checked);
    } catch (err) {
      checkbox.checked = !checked;
      alert(err.message || 'Failed to update watched status.');
    } finally {
      checkbox.disabled = false;
    }
  });

  // Land with the divider at the bottom of the viewport, so recently aired
  // episodes fill the screen and upcoming ones sit just below the fold.
  const targetY = todayMarker.getBoundingClientRect().bottom + window.scrollY - window.innerHeight + 12;
  window.scrollTo({ top: Math.max(0, targetY) });

  return handle;
}

// Paints straight away from this browser's last snapshot (if any), then
// repaints from progressively fresher sources: the server's local episode
// cache (fast), then a full request that first re-syncs from TMDB (slow
// when the sync is due). A repaint is skipped if nothing changed, the user
// left the page, or they've started scrolling or toggled an episode —
// repainting would yank them back to "Upcoming" or undo their change. The
// fresh data is still saved, so the next open shows it.
export async function renderCalendar(view) {
  const token = {};
  view._calendarToken = token;
  const stillHere = () => view._calendarToken === token && /^#\/?calendar/.test(window.location.hash);

  // Real user scrolling only (wheel/touch/keys) — the page's own landing
  // scroll and infinite-scroll prepends also fire 'scroll', so ignore that.
  let interacted = false;
  const markInteracted = () => {
    interacted = true;
  };
  const gestures = ['wheel', 'touchmove', 'keydown'];
  gestures.forEach((g) => window.addEventListener(g, markInteracted, { passive: true }));

  try {
    let shown = readSnapshot('calendar');
    let handle = null;
    if (shown) {
      handle = renderTimeline(view, shown);
    } else {
      view.innerHTML = '<p class="loading">Loading calendar…</p>';
    }

    for (const sync of [false, true]) {
      // Once a timeline is on screen, the rest is a background refresh.
      if (shown) startSyncIndicator(view, token);
      let data;
      try {
        data = await api.getCalendar({ sync });
      } catch (err) {
        // Nothing on screen yet, or the session expired: let the router
        // show the error / bounce to login. Otherwise keep what's showing.
        if (!shown || err.status === 401) throw err;
        return;
      }
      saveSnapshot('calendar', data);
      if (!stillHere()) return;
      if (JSON.stringify(data) === JSON.stringify(shown)) continue;
      // Something is already on screen and the user is using it: leave it,
      // but keep going so the server still syncs and the snapshot updates.
      if (shown && (interacted || handle?.touched)) continue;

      handle?.observer?.disconnect();
      handle = renderTimeline(view, data);
      shown = data;
      interacted = false; // renderTimeline's landing scroll isn't the user
    }
  } finally {
    gestures.forEach((g) => window.removeEventListener(g, markInteracted));
    stopSyncIndicator(view, token);
  }
}

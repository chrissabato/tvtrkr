// Thin fetch wrapper for our own PHP backend (which itself proxies TMDB).

// The browser's local calendar date (YYYY-MM-DD). The server's clock may be
// in a different timezone, so "has this episode aired yet" needs the
// viewer's own date, not the server's.
export function localToday() {
  const d = new Date();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${month}-${day}`;
}

// Per-browser snapshots of a page's last response, so reopening the app can
// paint instantly while fresh data loads. Best-effort: storage may be
// unavailable (private mode, quota), in which case pages just load normally.
const SNAPSHOT_PREFIX = 'tvtrkr:snapshot:';

export function readSnapshot(name) {
  try {
    return JSON.parse(localStorage.getItem(SNAPSHOT_PREFIX + name));
  } catch {
    return null;
  }
}

export function saveSnapshot(name, data) {
  try {
    localStorage.setItem(SNAPSHOT_PREFIX + name, JSON.stringify(data));
  } catch {
    // Skip the snapshot.
  }
}

// Called on logout so the next person on this browser never sees them.
export function clearSnapshots() {
  try {
    Object.keys(localStorage)
      .filter((k) => k.startsWith(SNAPSHOT_PREFIX) || k === 'tvtrkr:whattowatch')
      .forEach((k) => localStorage.removeItem(k));
  } catch {
    // Storage unavailable; nothing to clear.
  }
}

// Background-refresh indicator: a small spinner beside the page title
// (styled via .syncing in style.css), shown only if the refresh takes long
// enough to notice. `owner` is the calling render's token, so a stale
// render finishing late can't hide another page's spinner. The router also
// clears it on every navigation.
const SYNC_INDICATOR_DELAY_MS = 400;

export function startSyncIndicator(view, owner) {
  view._syncOwner = owner;
  clearTimeout(view._syncTimer);
  view._syncTimer = setTimeout(() => {
    if (view._syncOwner !== owner) return;
    view.classList.add('syncing');
    view.setAttribute('aria-busy', 'true');
  }, SYNC_INDICATOR_DELAY_MS);
}

export function stopSyncIndicator(view, owner) {
  if (owner !== undefined && view._syncOwner !== owner) return;
  view._syncOwner = null;
  clearTimeout(view._syncTimer);
  view.classList.remove('syncing');
  view.removeAttribute('aria-busy');
}

async function request(path, options = {}) {
  const res = await fetch(`/api${path}`, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });

  const data = await res.json().catch(() => ({}));

  if (!res.ok) {
    const err = new Error(data.error || `Request failed: ${res.status}`);
    err.status = res.status;
    throw err;
  }

  return data;
}

export const api = {
  // Auth
  getMe: () => request('/auth/me'),
  logout: () => request('/auth/logout', { method: 'POST' }),

  // Admin: allowed users
  listAllowedUsers: () => request('/admin/users'),
  addAllowedUser: (email) =>
    request('/admin/users', { method: 'POST', body: JSON.stringify({ email }) }),
  removeAllowedUser: (email) =>
    request(`/admin/users/${encodeURIComponent(email)}`, { method: 'DELETE' }),
  getMailUsage: () => request('/admin/mail-usage'),

  // TMDB proxy
  searchShows: (query, page = 1) =>
    request(`/tmdb/search?query=${encodeURIComponent(query)}&page=${page}`),
  discoverShows: (page = 1) => request(`/tmdb/discover?page=${page}`),
  getShow: (id) => request(`/tmdb/show/${id}`),
  getSeason: (id, seasonNumber) => request(`/tmdb/show/${id}/season/${seasonNumber}`),

  // What to Watch
  // sync: false answers from the server's episode cache without refreshing
  // it from TMDB first (fast, possibly slightly stale).
  getWhatToWatch: ({ sync = true } = {}) =>
    request(`/whattowatch?today=${localToday()}${sync ? '' : '&sync=0'}`),

  // People / public profiles
  listPeople: () => request('/people'),
  getPersonProfile: (id) => request(`/people/${id}`),

  // Watch with
  getWatchWith: (tmdbId) => request(`/shows/${tmdbId}/watch-with`),
  inviteWatchWith: (tmdbId, userId) =>
    request(`/shows/${tmdbId}/watch-with`, {
      method: 'POST',
      body: JSON.stringify({ user_id: userId }),
    }),
  leaveWatchWith: (tmdbId) => request(`/shows/${tmdbId}/watch-with`, { method: 'DELETE' }),
  listWatchInvites: () => request('/watch-invites'),
  acceptWatchInvite: (groupId) => request(`/watch-invites/${groupId}/accept`, { method: 'POST' }),
  declineWatchInvite: (groupId) => request(`/watch-invites/${groupId}/decline`, { method: 'POST' }),

  // My Services
  listServices: () => request('/services'),
  addService: (name) => request('/services', { method: 'POST', body: JSON.stringify({ name }) }),
  removeService: (name) => request(`/services?name=${encodeURIComponent(name)}`, { method: 'DELETE' }),

  // Watchlist
  listLibrary: () => request('/shows'),
  addToLibrary: (show) =>
    request('/shows', { method: 'POST', body: JSON.stringify(show) }),
  removeFromLibrary: (id) => request(`/shows/${id}`, { method: 'DELETE' }),

  // Watched episodes
  listWatched: (showId) => request(`/shows/${showId}/watched`),
  markWatched: (showId, season, episode) =>
    request(`/shows/${showId}/watched`, {
      method: 'POST',
      body: JSON.stringify({ season, episode }),
    }),
  unmarkWatched: (showId, season, episode) =>
    request(`/shows/${showId}/watched?season=${season}&episode=${episode}`, {
      method: 'DELETE',
    }),
  markSeasonWatched: (showId, season, episodeCount) =>
    request(`/shows/${showId}/watched/season/${season}`, {
      method: 'POST',
      body: JSON.stringify({ episode_count: episodeCount }),
    }),
  unmarkSeasonWatched: (showId, season) =>
    request(`/shows/${showId}/watched/season/${season}`, { method: 'DELETE' }),

  // Calendar
  // sync: false answers from the server's episode cache without refreshing
  // it from TMDB first (fast, possibly slightly stale).
  getCalendar: ({ sync = true } = {}) => request(`/calendar?today=${localToday()}${sync ? '' : '&sync=0'}`),
  getCalendarPage: (dir, cursor, limit = 20) =>
    request(
      `/calendar/more?dir=${dir}&air_date=${encodeURIComponent(cursor.air_date)}&show_id=${cursor.show_id}&season=${cursor.season_number}&episode=${cursor.episode_number}&limit=${limit}&today=${localToday()}`
    ),
};

export const TMDB_IMG = 'https://image.tmdb.org/t/p';
export function posterUrl(path, size = 'w342') {
  return path ? `${TMDB_IMG}/${size}${path}` : '';
}

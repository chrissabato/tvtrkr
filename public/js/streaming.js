// Rendering for the US streaming services the backend attaches to shows
// (see api/streaming.php). Services arrive best match first.
import { TMDB_IMG } from './api.js';

const LOCK_HTML =
  '<svg class="service-lock" viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 7V5a3.5 3.5 0 0 1 7 0v2" fill="none" stroke="currentColor" stroke-width="2"/><rect x="3" y="7" width="10" height="7.5" rx="1.5" fill="currentColor"/></svg>';

// `subscribed` is only set once the user has picked services on the My
// Services page; until then nothing is marked.
const isLocked = (service) => service.subscribed === false;

export function logoHtml(service, title = service.name) {
  if (!service.logo_path) return '';
  const locked = isLocked(service);
  return `
    <span class="service-logo${locked ? ' locked' : ''}" title="${title}">
      <img src="${TMDB_IMG}/w92${service.logo_path}" alt="${service.name}${locked ? ' (not subscribed)' : ''}" />
      ${locked ? LOCK_HTML : ''}
    </span>`;
}

// One small logo for a list row; hovering names every service. Services the
// user has sort first, so a locked logo means none of them are theirs.
export function serviceLogoHtml(services) {
  if (!services?.length) return '';
  const prefix = isLocked(services[0]) ? 'Not on your services. ' : '';
  return logoHtml(services[0], `${prefix}Streaming on ${services.map((s) => s.name).join(', ')}`);
}

// TMDB requires crediting JustWatch wherever this data is shown.
const CREDIT_HTML =
  'Streaming data from <a href="https://www.justwatch.com" target="_blank" rel="noopener">JustWatch</a>';

// Credit line for a list page, if any of its rows show a logo.
export function streamingCreditHtml(shows) {
  return shows.some((s) => s.streaming?.length) ? `<p class="streaming-credit">${CREDIT_HTML}</p>` : '';
}

// The show page's "Stream on" section.
export function streamOnHtml(show) {
  const services = show.streaming || [];
  if (!services.length) {
    return '<div class="stream-on"><span class="card-sub">Not on a US streaming service right now</span></div>';
  }

  const chips = services
    .map(
      (s) =>
        `<span class="service-chip${isLocked(s) ? ' locked' : ''}"${isLocked(s) ? ' title="Not subscribed"' : ''}>${logoHtml(s)}${s.name}</span>`
    )
    .join('');
  const options = show.streaming_link
    ? `<a href="${show.streaming_link}" target="_blank" rel="noopener">All watch options</a> · `
    : '';
  return `
    <div class="stream-on">
      <div class="card-sub">Stream on${isLocked(services[0]) ? ' (not on your services)' : ''} · <a href="#/services">My services</a></div>
      <div class="service-chips">${chips}</div>
      <p class="streaming-credit">${options}${CREDIT_HTML}</p>
    </div>
  `;
}

// Rendering for the US streaming services the backend attaches to shows
// (see api/streaming.php). Services arrive best match first.
import { TMDB_IMG } from './api.js';

function logoHtml(service, title) {
  return service.logo_path
    ? `<img class="service-logo" src="${TMDB_IMG}/w92${service.logo_path}" alt="${service.name}" title="${title}" />`
    : '';
}

// One small logo for a list row; hovering names every service.
export function serviceLogoHtml(services) {
  if (!services?.length) return '';
  return logoHtml(services[0], `Streaming on ${services.map((s) => s.name).join(', ')}`);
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
    .map((s) => `<span class="service-chip">${logoHtml(s, s.name)}${s.name}</span>`)
    .join('');
  const options = show.streaming_link
    ? `<a href="${show.streaming_link}" target="_blank" rel="noopener">All watch options</a> · `
    : '';
  return `
    <div class="stream-on">
      <div class="card-sub">Stream on</div>
      <div class="service-chips">${chips}</div>
      <p class="streaming-credit">${options}${CREDIT_HTML}</p>
    </div>
  `;
}

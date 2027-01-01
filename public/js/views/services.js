import { api } from '../api.js';
import { logoHtml } from '../streaming.js';

export async function renderServices(view) {
  view.innerHTML = '<p class="loading">Loading services…</p>';

  const services = await api.listServices();

  // Grouped once on load, so a service doesn't jump away as it's ticked.
  const isLikely = (s) => s.subscribed || s.on_my_shows;
  const optionHtml = (s) => `
    <label class="service-chip service-option">
      <input type="checkbox" data-index="${services.indexOf(s)}" ${s.subscribed ? 'checked' : ''} />
      ${logoHtml({ name: s.name, logo_path: s.logo_path })}${s.name}
    </label>`;
  const groupHtml = (title, group) =>
    group.length
      ? `<section><h2 class="section-title">${title}</h2><div class="service-chips">${group.map(optionHtml).join('')}</div></section>`
      : '';

  view.innerHTML = `
    <h2 class="section-title">My Services</h2>
    <p class="services-intro">Tick the services you have. Shows you can't watch on any of them get a lock on their logo; nothing is hidden.</p>
    <div class="search-row">
      <input type="search" id="service-filter" placeholder="Find a service" aria-label="Find a service" autocomplete="off" />
    </div>
    <div id="service-groups">
      ${groupHtml('Yours and on your shows', services.filter(isLikely))}
      ${groupHtml('All other services', services.filter((s) => !isLikely(s)))}
    </div>
    <p class="empty" id="service-none" hidden>No matching services.</p>
    <p class="streaming-credit">Streaming data from <a href="https://www.justwatch.com" target="_blank" rel="noopener">JustWatch</a></p>
  `;

  const groups = view.querySelector('#service-groups');

  view.querySelector('#service-filter').addEventListener('input', (e) => {
    const query = e.target.value.trim().toLowerCase();
    groups.querySelectorAll('.service-option').forEach((option) => {
      const service = services[option.querySelector('input').dataset.index];
      option.hidden = !service.name.toLowerCase().includes(query);
    });
    const sections = [...groups.querySelectorAll('section')];
    sections.forEach((section) => {
      section.hidden = !section.querySelector('.service-option:not([hidden])');
    });
    view.querySelector('#service-none').hidden = sections.some((section) => !section.hidden);
  });

  groups.addEventListener('change', async (e) => {
    const checkbox = e.target;
    const { name } = services[checkbox.dataset.index];
    checkbox.disabled = true;
    try {
      await (checkbox.checked ? api.addService(name) : api.removeService(name));
    } catch (err) {
      checkbox.checked = !checkbox.checked;
      alert(err.message || 'Failed to update your services.');
    }
    checkbox.disabled = false;
  });
}

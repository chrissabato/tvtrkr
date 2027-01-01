<?php
// Which US streaming services carry a show. TMDB supplies this (sourced from
// JustWatch, which must be credited wherever it's displayed) as part of the
// show details when 'watch/providers' is in append_to_response.

const STREAMING_REGION = 'US';

// Live-TV bundles carry nearly everything on cable, so they're listed after
// dedicated services rather than being picked as a show's main one.
const LIVE_TV_SERVICES = ['fuboTV', 'YouTube TV', 'Philo', 'Sling TV', 'Spectrum On Demand'];

// TMDB lists ad tiers and resold add-ons as separate providers ("Netflix
// Standard with Ads", "HBO Max Amazon Channel"). Maps each to the service a
// person would recognize. "The Roku Channel" is a real service, so only the
// "Roku Premium Channel" add-on suffix is stripped.
function streaming_service_name(string $providerName): string
{
    $name = strip_streaming_addon_suffix($providerName);
    $name = preg_replace('/\s+(Standard )?(Free )?with Ads$/i', '', $name);
    $name = preg_replace('/^(Paramount|Disney|Discovery|AMC|MGM)\s*(Plus|\+)/i', '$1+', $name);
    $name = preg_replace('/^(Paramount\+|Peacock)\s+(Premium Plus|Premium|Essential)$/i', '$1', $name);
    $name = preg_replace('/^Sling TV Orange$/i', 'Sling TV', $name);
    return preg_replace('/^Amazon Prime Video$/i', 'Prime Video', $name);
}

function strip_streaming_addon_suffix(string $providerName): string
{
    return preg_replace('/\s+(Amazon|Amzon|Apple TV|Roku Premium) Channel$/i', '', trim($providerName));
}

/**
 * @param array $details TMDB show details including 'watch/providers'
 * @return list<array{name: string, logo_path: ?string}> best match first;
 *         subscription, free and ad-supported only (not rent/buy)
 */
function streaming_services(array $details): array
{
    $region = $details['watch/providers']['results'][STREAMING_REGION] ?? [];

    $services = [];
    foreach (['flatrate', 'free', 'ads'] as $type) {
        foreach ($region[$type] ?? [] as $provider) {
            $rawName = trim($provider['provider_name']);
            $name = streaming_service_name($rawName);
            $isAddon = strip_streaming_addon_suffix($rawName) !== $rawName;
            // Prefer the service's own entry (and logo) over a resold add-on,
            // then TMDB's own ordering.
            $rank = [
                in_array($name, LIVE_TV_SERVICES, true) ? 1 : 0,
                $isAddon ? 1 : 0,
                (int) ($provider['display_priority'] ?? PHP_INT_MAX),
            ];
            if (!isset($services[$name]) || $rank < $services[$name]['rank']) {
                $services[$name] = ['name' => $name, 'logo_path' => $provider['logo_path'] ?? null, 'rank' => $rank];
            }
        }
    }

    usort($services, fn($a, $b) => $a['rank'] <=> $b['rank']);
    return array_map(fn($s) => ['name' => $s['name'], 'logo_path' => $s['logo_path']], $services);
}

// Caches a show's services so list views don't need a TMDB call per row.
function save_streaming_services(PDO $pdo, int $showId, array $services): void
{
    $pdo->prepare('
        INSERT INTO show_streaming (show_id, services) VALUES (?, ?)
        ON CONFLICT(show_id) DO UPDATE SET services = excluded.services
    ')->execute([$showId, json_encode($services)]);
}

// tmdb_id => cached services, for every show $userId tracks.
function streaming_by_show(PDO $pdo, int $userId): array
{
    $stmt = $pdo->prepare('
        SELECT st.show_id, st.services
        FROM show_streaming st
        JOIN shows s ON s.tmdb_id = st.show_id AND s.user_id = ?
    ');
    $stmt->execute([$userId]);
    return array_map(fn($json) => json_decode($json, true) ?? [], $stmt->fetchAll(PDO::FETCH_KEY_PAIR));
}

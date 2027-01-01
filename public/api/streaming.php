<?php
// Which US streaming services carry a show. TMDB supplies this (sourced from
// JustWatch, which must be credited wherever it's displayed) as part of the
// show details when 'watch/providers' is in append_to_response.

const STREAMING_REGION = 'US';

// TMDB spells some services differently in their add-on listing. Left apart,
// a subscriber would see the other spelling marked as not theirs.
const SERVICE_ALIASES = [
    'Curiosity Stream' => 'CuriosityStream',
    'AcornTV' => 'Acorn TV',
    'Broadway HD' => 'BroadwayHD',
    'HISTORY Vault' => 'History Vault',
    'Hidive' => 'HiDive',
    'RetroCrush' => 'Retrocrush',
    'MZ Choice' => 'Mhz Choice',
    'Shout! Factory' => 'Shout! Factory TV',
    'MyOutdoor TV' => 'MyOutdoorTV',
];

// Live-TV bundles carry nearly everything on cable, so they're listed after
// dedicated services rather than being picked as a show's main one.
const LIVE_TV_SERVICES = ['fuboTV', 'YouTube TV', 'Philo', 'Sling TV', 'Spectrum On Demand'];

// Listed by TMDB as providers, but you pay per title rather than subscribe.
const RENT_OR_BUY_STORES = ['Amazon Video', 'Apple TV Store', 'Google Play Movies', 'Fandango At Home', 'YouTube'];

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
    $name = preg_replace('/^Amazon Prime Video$/i', 'Prime Video', $name);
    return SERVICE_ALIASES[$name] ?? $name;
}

function strip_streaming_addon_suffix(string $providerName): string
{
    return preg_replace('/\s+(Amazon|Amzon|Apple TV|Roku Premium) Channel$/i', '', trim($providerName));
}

/**
 * Services carrying a show, best match first. Subscription, free and
 * ad-supported only (not rent/buy).
 *
 * @param array $details TMDB show details including 'watch/providers'
 * @return list<array{name: string, logo_path: ?string, free: bool}>
 */
function streaming_services(array $details): array
{
    $region = $details['watch/providers']['results'][STREAMING_REGION] ?? [];

    $providers = [];
    foreach (['flatrate' => false, 'free' => true, 'ads' => true] as $type => $free) {
        foreach ($region[$type] ?? [] as $provider) {
            $providers[] = $provider + ['free' => $free];
        }
    }
    return merge_streaming_providers($providers);
}

// Every US service a user could say they have, for the My Services page.
function streaming_service_catalog(): array
{
    $providers = tmdb_get('/watch/providers/tv', ['watch_region' => STREAMING_REGION])['results'] ?? [];
    // Unlike a show's listing, display_priority here isn't region-specific.
    foreach ($providers as &$provider) {
        $provider['display_priority'] = $provider['display_priorities'][STREAMING_REGION] ?? PHP_INT_MAX;
    }
    unset($provider);
    return array_values(array_filter(
        merge_streaming_providers($providers),
        fn($s) => !in_array($s['name'], RENT_OR_BUY_STORES, true)
    ));
}

// Collapses TMDB provider entries into one per recognizable service.
function merge_streaming_providers(array $providers): array
{
    $services = [];
    foreach ($providers as $provider) {
        $rawName = trim($provider['provider_name']);
        $name = streaming_service_name($rawName);
        $isAddon = strip_streaming_addon_suffix($rawName) !== $rawName;
        $free = ($provider['free'] ?? false) || ($services[$name]['free'] ?? false);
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
        $services[$name]['free'] = $free;
    }

    usort($services, fn($a, $b) => $a['rank'] <=> $b['rank']);
    return array_map(
        fn($s) => ['name' => $s['name'], 'logo_path' => $s['logo_path'], 'free' => $s['free']],
        $services
    );
}

// Names of the services a user says they subscribe to.
function user_service_names(PDO $pdo, int $userId): array
{
    $stmt = $pdo->prepare('SELECT service FROM user_services WHERE user_id = ?');
    $stmt->execute([$userId]);
    return $stmt->fetchAll(PDO::FETCH_COLUMN);
}

// Flags each service with whether the user can watch on it, and moves those
// to the front. Free services need no subscription. Left unflagged until the
// user has picked some services, so the app doesn't claim they have none.
function mark_subscribed(array $services, array $mine): array
{
    if (!$mine) {
        return $services;
    }
    foreach ($services as &$service) {
        $service['subscribed'] = ($service['free'] ?? false) || in_array($service['name'], $mine, true);
    }
    unset($service);
    usort($services, fn($a, $b) => $b['subscribed'] <=> $a['subscribed']);
    return $services;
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

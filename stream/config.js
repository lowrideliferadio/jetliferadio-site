/* Jet Life Radio — STATION CONNECTION SETTINGS (the ONLY place backend URLs live).
   Used by the stream control page (stream/) and the studio remote (stream/studio/).

   Today there is no Jet Life station server, so everything is left empty and the control pages run
   as a labeled DEMO (nothing is sent anywhere, nothing broadcasts).

   To connect the real station later:
     1) fill in STREAM_URL (public listen URL) and API_BASE (control API),
     2) set STATION_IS_LIVE to true.
   Never put passwords or API keys in this file — it is public. */
window.DW_STATION = {
  /* Control API root, no trailing slash. Example: 'https://stream.jetliferadio.com/api' */
  API_BASE: 'https://stream.jetliferadio.com/api',

  /* Public MP3 listen URL. Example: 'https://stream.jetliferadio.com/stream' */
  STREAM_URL: 'https://stream.jetliferadio.com/stream',
  /* Optional AAC mount. */
  STREAM_AAC_URL: 'https://stream.jetliferadio.com/stream.aac',

  /* Icecast status JSON for now-playing on the public site.
     Example: 'https://stream.jetliferadio.com/status-json.xsl' */
  STATUS_URL: 'https://stream.jetliferadio.com/status-json.xsl',

  /* Flip to true ONLY when STREAM_URL is a real, running Jet Life stream.
     While false the public site shows OFF AIR · DEMO and nothing plays. */
  STATION_IS_LIVE: true,

  /* 'cookie' = the browser sends the login cookie set by the station (CORS with credentials);
     'bearer' = the owner pastes a token in Settings (kept for this browser tab only). */
  AUTH: 'cookie',

  /* Paths under API_BASE, using the Lowride station API's own route names (API_BASE = "https://<station>/api").
     Buttons are sent to these routes by lr/bridge.js. See API-CONTRACT.md. */
  ENDPOINTS: {
    health: '/health', status: '/nowplaying', upcoming: '/air/upcoming', listeners: '/listeners',
    history: '/history', opsHealth: '/ops/health', audit: '/audit', bossChat: '/manager/chat'
  },

  TIMEZONE: 'America/Chicago',

  /* STATION IDENTITY — everything that makes this control room "Jet Life" lives here and in ../theme.json
     (theme.json = name, tagline, socials, colors). To reuse the control room
     for another station, change these values only. */
  IDENTITY: {
    NAME: '',                       /* blank = use theme.json text.stationName */
    SUBLINE: 'BROADCASTER · CLOUD', /* small line under the name in the header */
    LOGO: 'assets/jlr-mark.png', LOGO_ALT: 'Jet Life Radio',
    LOGO_MINI: 'assets/jlr-mini.png',   /* window title bars */
    PUBLIC_SITE: '../',             /* the station's public player page (relative or full URL) */
    DOMAIN: '',                     /* e.g. 'jetliferadio.com' once it exists */
    /* AI host names shown in the studio, crew chat and demo. Produced voices are women-only. */
    HOSTS: [{ id: 'h1', name: 'Host One' }, { id: 'h2', name: 'Host Two' }],
    STORAGE_PREFIX: 'jlr'            /* browser storage prefix so two stations on one domain never mix drafts */
  }
};

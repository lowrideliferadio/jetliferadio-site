/* Site configuration — the only place with station URLs. */
window.ETB_SITE = {
  prelaunch: false,  // stream.jetliferadio.com is on the air (AutoDJ live since 2026-12-03)
  station: 'Jet Life Radio',
  tagline: 'Curren$y and the Jet Life Recordings catalog · live 24/7',
  api: 'https://stream.jetliferadio.com',              // ET Broadcaster API (now playing, schedule, map)
  streams: {
    mp3: 'https://stream.jetliferadio.com/stream',  // MP3 320k (every browser) via Caddy :443
    aac: 'https://stream.jetliferadio.com/stream.aac',
    hls: 'https://stream.jetliferadio.com/hls/live.m3u8',   // iPhone only, and only when the playlist checks live (js/streams.js)
    low: 'https://stream.jetliferadio.com/stream.low.aac',   // AAC-LC 64k mobile stream, used on a real stall / slow network when the mount exists
  },
  studioOrigin: 'https://studio.jetliferadio.com',   // the owner studio may live-preview settings in an iframe
  apparel: 'https://jetlifeapparel.com',             // official shop (clean URL, no ad/UTM parameters)
  youtube: 'https://www.youtube.com/@jetliferecordings', // official Jet Life Recordings channel
  // Homepage video deck: this official clip is always the first item; the rest of the catalog keeps feed order after it.
  videoFirst: { id: 'aA3C8HzuXzA', title: 'Raps and Low-riders S4 EP4' },
  // Prelaunch only: official Curren$y uploads from that channel, played via youtube-nocookie. No audio files in this repo. Ignored once prelaunch is false.
  testTracks: [
    { id: 'oyYh6NWMdKk', title: 'Kamikaze Drive', artist: 'Curren$y & Harry Fraud' },
    { id: 'lTr9Hvmro0k', title: 'Colorblast', artist: 'Curren$y & Harry Fraud' }
  ],
  socials: [ // text links only (no third-party logos)
    {label: 'YouTube', url: 'https://www.youtube.com/@jetliferecordings'}   // real links only (no '#' placeholders)
  ]
};

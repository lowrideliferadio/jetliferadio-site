/* Site configuration — the only place with station URLs. */
window.ETB_SITE = {
  prelaunch: true,   // flip to false once stream.jetliferadio.com is on the air
  station: 'Jet Life Radio',
  tagline: 'Curren$y and the Jet Life Recordings catalog · live 24/7',
  api: 'https://stream.jetliferadio.com',              // ET Broadcaster API (now playing, schedule, requests, map)
  streams: {
    mp3: 'https://stream.jetliferadio.com/stream',  // MP3 128k (every browser) via Caddy :443
    aac: 'https://stream.jetliferadio.com/stream.aac'
  },
  studioOrigin: 'https://studio.jetliferadio.com',   // the owner studio may live-preview settings in an iframe
  apparel: 'https://jetlifeapparel.com',             // official shop (clean URL, no ad/UTM parameters)
  youtube: 'https://www.youtube.com/@jetliferecordings', // official Jet Life Recordings channel
  // Prelaunch only: official Curren$y uploads from that channel, played via youtube-nocookie. No audio files in this repo. Ignored once prelaunch is false.
  testTracks: [
    { id: 'oyYh6NWMdKk', title: 'Kamikaze Drive', artist: 'Curren$y & Harry Fraud' },
    { id: 'lTr9Hvmro0k', title: 'Colorblast', artist: 'Curren$y & Harry Fraud' }
  ],
  socials: [ // text links only (no third-party logos)
    {label: 'Instagram', url: '#'}, {label: 'TikTok', url: '#'}, {label: 'YouTube', url: 'https://www.youtube.com/@jetliferecordings'}, {label: 'Facebook', url: '#'}
  ]
};

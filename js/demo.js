/* EXAMPLE DATA for ?demo=1 previews (invented songs/shows; clearly labelled on the page). */
window.ETB_DEMO = p => {
  const now = Date.now() / 1000; p = p.split('?')[0];
  return ({
    '/api/nowplaying': {on_air: true, live: false, show: 'Cabin Pressure', listeners: 614, now: {title: 'Runway Lights', artist: 'Catalog Preview', duration: 214, elapsed: 83}},
    '/api/schedule': {current: {id: 3}, shows: [
      {id: 1, name: 'Overnight Flight', days: 'mon,tue,wed,thu,fri,sat,sun', start_min: 0, end_min: 360, color: '#3A3A3A', host: 'Auto DJ'},
      {id: 2, name: 'Morning Departure', days: 'mon,tue,wed,thu,fri', start_min: 360, end_min: 600, color: '#C9A24A', host: 'Auto DJ'},
      {id: 3, name: 'Cabin Pressure', days: 'mon,tue,wed,thu,fri', start_min: 600, end_min: 960, color: '#8A8A8A', host: 'Auto DJ'},
      {id: 4, name: 'Andretti Afternoon', days: 'mon,tue,wed,thu,fri', start_min: 960, end_min: 1140, color: '#C9A24A', host: 'Auto DJ'},
      {id: 5, name: 'Pilot Talk', days: 'mon,tue,wed,thu,fri,sat', start_min: 1140, end_min: 1320, color: '#B8B8B8', host: 'Auto DJ'},
      {id: 6, name: 'After Hours', days: 'mon,tue,wed,thu,fri,sat,sun', start_min: 1320, end_min: 1440, color: '#2A2A2A', host: 'Auto DJ'},
      {id: 7, name: 'Weekend Jet Life', days: 'sat,sun', start_min: 600, end_min: 1320, color: '#C9A24A', host: 'Guest DJs'}]},
    '/api/history': [['Runway Lights', 'Catalog Preview'], ['Cabin Pressure', 'Catalog Preview'], ['Station ID', 'Jet Life Radio'], ['New Orleans Nights', 'Catalog Preview'],
      ['High Altitude', 'Catalog Preview'], ['Jet Setting', 'Catalog Preview'], ['After Hours', 'Catalog Preview']].map((x, i) => ({ts: now - 40 - i * 240, title: x[0], artist: x[1]})),
    '/api/public/map': {listeners: 0, countries: 0, points: []},   // no invented cities, even in ?demo=1
    '/api/public/site': {station: 'Jet Life Radio', tagline: 'Curren$y and the Jet Life Recordings catalog · live 24/7', hero_text: '', banner: {enabled: false},
      theme: {scheme: 'jet-black', accent: '#c9a24a', accent2: '#d4c4a0', bg: '#050505'}, decks: {enabled: ['nightrider', 'multicd', 'stack', 'touch'], default: 'nightrider'},
      background: {type: 'preset', preset: 'night-sky'},
      video: {enabled: false, loop: true, shuffle: false}},
    '/api/public/videos': []
  })[p] || {};
};

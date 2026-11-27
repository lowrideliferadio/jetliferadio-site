/* EXAMPLE DATA for ?demo=1 previews (invented songs/shows; clearly labelled on the page). */
window.ETB_DEMO = p => {
  const now = Date.now() / 1000; p = p.split('?')[0];
  return ({
    '/api/nowplaying': {on_air: true, live: false, show: 'Cabin Pressure', listeners: 614, now: {title: 'Runway Lights', artist: 'Catalog Preview', duration: 214, elapsed: 83}},
    '/api/schedule': {current: {id: 3}, shows: [
      {id: 1, name: 'Overnight Flight', days: 'mon,tue,wed,thu,fri,sat,sun', start_min: 0, end_min: 360, color: '#3A3A3A', host: 'Auto DJ'},
      {id: 2, name: 'Morning Departure', days: 'mon,tue,wed,thu,fri', start_min: 360, end_min: 600, color: '#C9A24A', host: 'Auto DJ'},
      {id: 3, name: 'Cabin Pressure', days: 'mon,tue,wed,thu,fri', start_min: 600, end_min: 960, color: '#8A8A8A', host: 'DJ E.T.'},
      {id: 4, name: 'Andretti Afternoon', days: 'mon,tue,wed,thu,fri', start_min: 960, end_min: 1140, color: '#C9A24A', host: 'Auto DJ'},
      {id: 5, name: 'Pilot Talk', days: 'mon,tue,wed,thu,fri,sat', start_min: 1140, end_min: 1320, color: '#B8B8B8', host: 'Auto DJ'},
      {id: 6, name: 'After Hours', days: 'mon,tue,wed,thu,fri,sat,sun', start_min: 1320, end_min: 1440, color: '#2A2A2A', host: 'Auto DJ'},
      {id: 7, name: 'Weekend Jet Life', days: 'sat,sun', start_min: 600, end_min: 1320, color: '#C9A24A', host: 'Guest DJs'}]},
    '/api/history': [['Runway Lights', 'Catalog Preview'], ['Cabin Pressure', 'Catalog Preview'], ['Station ID', 'Jet Life Radio'], ['New Orleans Nights', 'Catalog Preview'],
      ['High Altitude', 'Catalog Preview'], ['Jet Setting', 'Catalog Preview'], ['After Hours', 'Catalog Preview']].map((x, i) => ({ts: now - 40 - i * 240, title: x[0], artist: x[1]})),
    '/api/public/map': {listeners: 614, countries: 14, points: [[29.95, -90.07, 142, 'New Orleans'], [34, -118, 98, 'Los Angeles'], [29.8, -95.4, 71, 'Houston'],
      [33.75, -84.39, 54, 'Atlanta'], [40.7, -74, 48, 'New York'], [41.85, -87.65, 36, 'Chicago'], [32.8, -96.8, 33, 'Dallas'],
      [37.8, -122.4, 29, 'San Francisco'], [25.8, -80.2, 22, 'Miami'], [51.5, 0, 18, 'London'], [48.9, 2.3, 14, 'Paris'],
      [35.7, 139.7, 16, 'Tokyo'], [43.7, -79.4, 12, 'Toronto'], [-33.9, 151.2, 9, 'Sydney']].map(a => ({lat: a[0], lon: a[1], listeners: a[2], label: a[3]}))},
    '/api/public/site': {station: 'Jet Life Radio', tagline: 'Curren$y and the Jet Life Recordings catalog · live 24/7', hero_text: '', banner: {enabled: false},
      theme: {scheme: 'jet-black', accent: '#c9a24a', accent2: '#d4c4a0', bg: '#050505'}, decks: {enabled: ['nightrider', 'multicd', 'stack', 'touch'], default: 'nightrider'},
      background: {type: 'preset', preset: 'night-sky'},
      video: {enabled: false, loop: true, shuffle: false}},
    '/api/public/videos': [],
    '/api/requestable': [{id: 1, title: 'Runway Lights', artist: 'Catalog Preview'}, {id: 2, title: 'Cabin Pressure', artist: 'Catalog Preview'}, {id: 3, title: 'New Orleans Nights', artist: 'Catalog Preview'}]
  })[p] || {};
};

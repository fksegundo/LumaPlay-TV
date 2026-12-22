(function (global) {
  'use strict';

  // Curated Allowlist for children up to 10 years old (validated against real Xtream catalog)
  var DEFAULT_ALLOWLIST = [
    'casa mágica da gabby',
    'bluey',
    'doozie',
    'cãezinhos',
    'puppy dog pals',
    'pokémon',
    'pokemon',
    'captain tsubasa',
    'capitão tsubasa',
    'super campeões',
    'carros',
    'carros na estrada',
    'mickey',
    'minnie',
    'pato donald',
    'pateta',
    'princesa sofia',
    'elena de avalor',
    'doutora brinquedos',
    'doug',
    'peanuts',
    'charlie brown',
    'snoopy',
    'sonic',
    'fancy nancy',
    'spidey',
    'vera e o reino',
    'true and the rainbow',
    'dora, a aventureira',
    'dora a aventureira',
    'dora e seus amigos',
    'go, diego, go',
    'patrulha canina',
    'paw patrol',
    'peppa pig',
    'galinha pintadinha',
    'mundo bita',
    'turma da mônica',
    'toy story',
    'procurando nemo',
    'procurando dory',
    'frozen',
    'moana',
    'encanto',
    'o rei leão',
    'a guarda do leão',
    'madagascar',
    'pinguins de madagascar',
    'meu malvado favorito',
    'minions',
    'divertida mente',
    'shrek',
    'gato de botas',
    'kung fu panda',
    'como treinar o seu dragão',
    'bob esponja',
    'kamp koral',
    'scooby-doo',
    'scooby doo',
    'tom e jerry',
    'tom & jerry',
    'looney tunes',
    'pernalonga',
    'miraculous',
    'ladybug',
    'masha e o urso',
    'pj masks',
    'pocoyo',
    'octonautas',
    'pica-pau',
    'garfield',
    'shaun, o carneiro',
    'shaun o carneiro',
    'smurfs',
    'cocomelon',
    'blaze e os monster',
    'george, o curioso',
    'barbie',
    'super wings',
    'gumball',
    'ursos sem curso',
    'os incríveis',
    'monstros s.a',
    'universidade monstros',
    'monstros no trabalho',
    'enrolados',
    'cinderela',
    'a bela e a fera',
    'branca de neve',
    'aladdin',
    'ratatouille',
    'wall-e',
    'up: altas aventuras',
    'up - altas aventuras',
    'luca',
    'viva: a vida é uma festa',
    'elemental',
    'zootopia',
    'detona ralph',
    'wifi ralph',
    'operação big hero',
    'trolls',
    'sing:',
    'sing 2',
    'pets: a vida secreta',
    'a era do gelo',
    'hotel transilvânia',
    'os croods',
    'super mario bros',
    'paddington',
    'chaves',
    'chapolin',
    'mansão foster',
    'meu amigãozão',
    'show da luna',
    'detetives do prédio azul',
    'irmão do jorel',
    'peixonauta',
    'cocoricó',
    'castelo rá-tim-bum',
    'sítio do picapau',
    'ben 10',
    'jovens titãs em ação',
    'beyblade',
    'digimon'
  ];

  var DEFAULT_LIVE_ALLOWLIST = [
    'discovery kids',
    'cartoon network',
    'cartoonito',
    'disney channel',
    'disney junior',
    'disney jr',
    'gloob',
    'gloobinho',
    'nick jr',
    'nickelodeon',
    'dreamworks',
    'zoomoo',
    'tv ra tim bum',
    'tv rá tim bum',
    'baby tv',
    'babytv',
    'box kids',
    'playkids',
    'tv kids',
    'urban kids',
    '+sbt tv kids'
  ];

  // Safety blocklist to guarantee zero adult/horror false positives
  var SAFETY_BLOCKLIST = [
    'maldição', 'maldicao', 'armageddon', 'carros únicos', 'carros unicos',
    'quatro cavaleiros', 'assassin', 'morte', 'mortos', 'terror', 'vingança',
    'vinganca', 'vingadora', 'pedófil', 'pedofil', 'bilionár', 'bilionar',
    'usurpadora', 'desencanto', '(des)encanto', 'sombrio', 'sangue', 'auschwitz',
    'acumuladores', 'velozes', 'milionário', 'milionario', 'virgem', 'amante',
    'pecado', 'crime', 'homicídio', 'homicidio', 'zumbi', 'demônio', 'demonio',
    'inferno', 'diabo', 'apocalipse', 'massacre', '18+', 'xxx', 'erótico',
    'erotico', 'proibido', 'sequestro', 'cárcere', 'carcere', 'noite de terror'
  ];

  function normalize(str) {
    return String(str || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
  }

  function escapeRegex(s) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function compilePhraseRegex(list) {
    var clean = (list || [])
      .map(function (x) { return normalize(x).trim(); })
      .filter(function (x) { return x.length >= 2; });
    if (!clean.length) return null;
    return new RegExp('(?:^|[^a-z0-9])(' + clean.map(escapeRegex).join('|') + ')(?:$|[^a-z0-9])', 'i');
  }

  var rxBlock = new RegExp(SAFETY_BLOCKLIST.map(function (w) { return escapeRegex(normalize(w)); }).join('|'), 'i');
  var rxDefaultLive = compilePhraseRegex(DEFAULT_LIVE_ALLOWLIST);

  var cacheKey = '';
  var cachedAllowRx = null;

  function getAllowRegex(profile) {
    var list = (profile && Array.isArray(profile.kidsAllowlist) && profile.kidsAllowlist.length)
      ? profile.kidsAllowlist
      : DEFAULT_ALLOWLIST;
    var key = list.join('|');
    if (key !== cacheKey) {
      cacheKey = key;
      cachedAllowRx = compilePhraseRegex(list);
    }
    return cachedAllowRx;
  }

  var Kids = {
    DEFAULT_ALLOWLIST: DEFAULT_ALLOWLIST.slice(),
    DEFAULT_LIVE_ALLOWLIST: DEFAULT_LIVE_ALLOWLIST.slice(),

    isAllowedTitle: function (name, profile) {
      var n = normalize(name).trim();
      if (!n) return false;
      if (rxBlock.test(n)) return false;
      var rx = getAllowRegex(profile);
      return rx ? rx.test(n) : false;
    },

    isAllowedChannel: function (name) {
      var n = normalize(name).trim();
      if (!n || rxBlock.test(n)) return false;
      return rxDefaultLive ? rxDefaultLive.test(n) : false;
    },

    filterTitles: function (items, profile) {
      if (!profile || !profile.isKids) return items || [];
      return (items || []).filter(function (it) {
        return Kids.isAllowedTitle(it && it.name, profile);
      });
    },

    filterChannels: function (channels, profile) {
      if (!profile || !profile.isKids) return channels || [];
      return (channels || []).filter(function (ch) {
        return Kids.isAllowedChannel(ch && ch.name);
      });
    }
  };

  global.VSKids = Kids;
})(window);

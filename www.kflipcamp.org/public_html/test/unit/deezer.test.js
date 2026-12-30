const expect = require('expect.js');

const deezer = require('../../deezer');
const t = deezer.__test;

// Helper: fake https.get that picks a response body based on the requested URL.
// `respond(url)` returns the JSON-able body for that URL.
function makeFakeHttpGet(respond, requests) {
  return function fakeGet(url, cb) {
    if (requests) {
      requests.push(url);
    }
    const handlers = {};
    const res = {
      statusCode: 200,
      on: function (event, handler) {
        handlers[event] = handler;
        return res;
      },
    };

    cb(res);

    if (handlers.data) {
      handlers.data(Buffer.from(JSON.stringify(respond(url)), 'utf8'));
    }
    if (handlers.end) {
      handlers.end();
    }

    return {
      setTimeout: function () {},
      on: function () {},
      destroy: function () {},
    };
  };
}

// Helper: build a Deezer search result row.
function row(artist, title, album, cover) {
  return {
    title,
    artist: { name: artist },
    album: { title: album, cover_big: cover || `http://example.com/${encodeURIComponent(album)}.jpg` },
  };
}

describe('deezer', function () {
  describe('BuildQuery', function () {
    it('builds a lower case fielded query for artist and track only', function () {
      const url = t.BuildQuery({ artist: 'Aloe Blacc', track: 'I Need A Dollar', album: 'Good Things' });

      expect(url).to.be('https://api.deezer.com/search?q=' + encodeURIComponent('artist:"aloe blacc" track:"i need a dollar"'));
    });

    it('builds a plain keyword query when asked', function () {
      const url = t.BuildQuery({ artist: 'Aloe Blacc', track: 'I Need A Dollar' }, true);

      expect(url).to.be('https://api.deezer.com/search?q=' + encodeURIComponent('aloe blacc i need a dollar'));
    });

    it('strips double quotes and skips missing values', function () {
      const url = t.BuildQuery({ artist: 'The "Band"', track: '' });

      expect(url).to.be('https://api.deezer.com/search?q=' + encodeURIComponent('artist:"the band"'));
    });
  });

  describe('CleanForSearch', function () {
    it('removes bracketed tags, leading "The" and confusing punctuation', function () {
      expect(t.CleanForSearch('The Christmas Song (Remix) [Live]')).to.be('Christmas Song');
      expect(t.CleanForSearch('The Brecker Brothers & Steve Khan')).to.be('Brecker Brothers Steve Khan');
      expect(t.CleanForSearch('*NSYNC')).to.be('NSYNC');
      expect(t.CleanForSearch('Shaw, Robert Chorale')).to.be('Shaw Robert Chorale');
    });

    it('copes with missing input', function () {
      expect(t.CleanForSearch(undefined)).to.be('');
      expect(t.CleanForSearch(null)).to.be('');
    });
  });

  describe('WordMatchScore', function () {
    it('returns the fraction of our words found in theirs, ignoring "the" and "and"', function () {
      expect(t.WordMatchScore('Robert Shaw Chorale', 'The Robert Shaw Chorale')).to.be(1);
      expect(t.WordMatchScore('Boys II Men', 'Boyz II Men')).to.be(2 / 3);
      expect(t.WordMatchScore('Chieftains', 'Rickie Lee Jones')).to.be(0);
    });

    it('returns 0 when either side has no usable words', function () {
      expect(t.WordMatchScore('', 'Anything')).to.be(0);
      expect(t.WordMatchScore('Anything', '')).to.be(0);
    });
  });

  describe('ArtistMatches', function () {
    it('tolerates a leading "The", word order and small spelling differences', function () {
      expect(t.ArtistMatches('Mormon Tabernacle Choir', 'The Mormon Tabernacle Choir')).to.be(true);
      expect(t.ArtistMatches('Shaw, Robert Chorale', 'The Robert Shaw Chorale')).to.be(true);
      expect(t.ArtistMatches('Boys II Men', 'Boyz II Men')).to.be(true);
    });

    it('accepts a collaboration when half of our words match', function () {
      expect(t.ArtistMatches('The Brecker Brothers & Steve Khan', 'Steve Khan')).to.be(true);
    });

    it('rejects unrelated artists', function () {
      expect(t.ArtistMatches('The Chieftains', 'Rickie Lee Jones')).to.be(false);
      expect(t.ArtistMatches('*NSYNC', 'NOT A TOY')).to.be(false);
    });

    it('requires a whole-name match for one-word artists', function () {
      expect(t.ArtistMatches('King', 'B.B. King')).to.be(false);
      expect(t.ArtistMatches('Fisher', 'Eddie Fisher')).to.be(false);
      expect(t.ArtistMatches('Train', 'Train')).to.be(true);
      expect(t.ArtistMatches('Dion', 'DION')).to.be(true);
    });
  });

  describe('RankResults', function () {
    function body(rows) {
      return JSON.stringify({ data: rows });
    }

    it('drops results from a different artist when the artist is required', function () {
      const result = JSON.parse(
        t.RankResults(body([row('Mariah Carey', 'O Holy Night', 'Merry Christmas'), row('The Chieftains', 'O Holy Night', 'Bells')]), 'The Chieftains', '', true, 'O Holy Night')
      );

      expect(result.data).to.have.length(1);
      expect(result.data[0].artist.name).to.be('The Chieftains');
    });

    it('requires at least half of the track words, ignoring bracketed tags', function () {
      const rows = [row('Peggy Lee', 'Something Else Entirely', 'A'), row('Peggy Lee', 'The Christmas Spell', 'B')];
      const result = JSON.parse(t.RankResults(body(rows), 'Peggy Lee', '', true, 'The Christmas Spell [Live]'));

      expect(result.data).to.have.length(1);
      expect(result.data[0].title).to.be('The Christmas Spell');
    });

    it('requires every word of a one or two word track title', function () {
      const rows = [row('Eddie Fisher', 'Christmas Day', 'A')];
      const result = JSON.parse(t.RankResults(body(rows), 'Eddie Fisher', '', true, 'Christmas Face'));

      expect(result.data).to.have.length(0);
    });

    it('does not filter by artist or track when not required', function () {
      const rows = [row('Someone Else', 'Different Song', 'A')];
      const result = JSON.parse(t.RankResults(body(rows), 'Artist', '', false));

      expect(result.data).to.have.length(1);
    });

    it('puts the best album match first without discarding other albums', function () {
      const rows = [row('Bing Crosby', 'White Christmas', 'Ultimate Christmas'), row('Bing Crosby', 'White Christmas', 'White Christmas')];
      const result = JSON.parse(t.RankResults(body(rows), 'Bing Crosby', 'White Christmas', true, 'White Christmas'));

      expect(result.data).to.have.length(2);
      expect(result.data[0].album.title).to.be('White Christmas');
    });

    it('keeps Deezer order when no album is known or albums tie', function () {
      const rows = [row('Some Band', 'Song', 'First'), row('Some Band', 'Song', 'Second')];
      const result = JSON.parse(t.RankResults(body(rows), 'Some Band', 'Unrelated Album', true, 'Song'));

      expect(result.data[0].album.title).to.be('First');
    });

    it('returns an empty string for unparseable input', function () {
      expect(t.RankResults('not json', 'Artist', '', true, 'Track')).to.be('');
    });
  });

  describe('UpdateNowPlaying', function () {
    beforeEach(function () {
      t.setEnabled(true);
    });

    it('uses the exact search result when it has matches', async function () {
      const requests = [];
      t.setHttpGet(
        makeFakeHttpGet(function () {
          return { data: [row('Boyz II Men', 'Let It Snow', 'What Christmas Means', 'http://example.com/exact.jpg')] };
        }, requests)
      );

      await deezer.UpdateNowPlaying('Boyz II Men - Let It Snow');

      expect(requests).to.have.length(1);
      expect(requests[0]).to.contain(encodeURIComponent('artist:"boyz ii men" track:"let it snow"'));
      expect(deezer.AlbumImage()).to.be('http://example.com/exact.jpg');
    });

    it('falls back to a cleaned keyword search when the exact search is empty', async function () {
      const requests = [];
      t.setHttpGet(
        makeFakeHttpGet(function (url) {
          if (url.includes(encodeURIComponent('artist:'))) {
            return { data: [], total: 0 };
          }
          return { data: [row('The Mormon Tabernacle Choir', 'Silent Night', 'Christmas', 'http://example.com/fallback.jpg')] };
        }, requests)
      );

      await deezer.UpdateNowPlaying('Mormon Tabernacle Choir - Silent Night (Live)');

      expect(requests).to.have.length(2);
      expect(requests[1]).to.be('https://api.deezer.com/search?q=' + encodeURIComponent('mormon tabernacle choir silent night'));
      expect(deezer.AlbumImage()).to.be('http://example.com/fallback.jpg');
    });

    it('does not use a fallback result from a different artist', async function () {
      // First establish a known image, then make sure a bad match does not replace it with the wrong album.
      t.setHttpGet(makeFakeHttpGet(function () { return { data: [row('Known Artist', 'Known Song', 'Known', 'http://example.com/known.jpg')] }; }));
      await deezer.UpdateNowPlaying('Known Artist - Known Song');
      expect(deezer.AlbumImage()).to.be('http://example.com/known.jpg');

      t.setHttpGet(
        makeFakeHttpGet(function (url) {
          if (url.includes(encodeURIComponent('artist:'))) {
            return { data: [] };
          }
          return { data: [row('Rickie Lee Jones', 'O Holy Night', 'The Bells Of Dublin', 'http://example.com/wrong.jpg')] };
        })
      );

      await deezer.UpdateNowPlaying('The Chieftains - O Holy Night');

      expect(deezer.AlbumImage()).to.not.be('http://example.com/wrong.jpg');
      expect(deezer.AlbumImage()).to.not.be('http://example.com/known.jpg');
    });

    it('does not throw when the title has no artist/track separator', async function () {
      t.setHttpGet(makeFakeHttpGet(function () { return { data: [] }; }));

      await deezer.UpdateNowPlaying('Just a title');
    });

    it('does nothing when disabled', async function () {
      const requests = [];
      t.setHttpGet(makeFakeHttpGet(function () { return { data: [] }; }, requests));
      t.setEnabled(false);

      await deezer.UpdateNowPlaying('Anyone - Anything');

      expect(requests).to.have.length(0);
    });
  });

  describe('ParseDeezerAlbumInfo', function () {
    it('treats an error payload as unknown', function () {
      t.ParseDeezerAlbumInfo(JSON.stringify({ error: { type: 'Exception' } }));

      expect(deezer.AlbumImage()).to.be.ok();
    });

    it('treats empty or malformed payloads as unknown without throwing', function () {
      t.ParseDeezerAlbumInfo(JSON.stringify({ data: [] }));
      t.ParseDeezerAlbumInfo('not json');
      t.ParseDeezerAlbumInfo('');
    });

    it('selects the largest available cover', function () {
      const payload = { data: [{ album: { cover_small: 's.jpg', cover_medium: 'm.jpg', cover_big: 'b.jpg' } }] };

      t.ParseDeezerAlbumInfo(JSON.stringify(payload));

      expect(deezer.AlbumImage()).to.be('b.jpg');
    });
  });
});


const expect = require('expect.js');

const fmt = require('../../ottoformat');

describe('ottoformat', function () {
  describe('cleanArtistName', function () {
    it('strips leading numbering and bullets', function () {
      expect(fmt.cleanArtistName('1. The Band')).to.be('The Band');
      expect(fmt.cleanArtistName('- The Band')).to.be('The Band');
      expect(fmt.cleanArtistName('** The Band')).to.be('The Band');
      expect(fmt.cleanArtistName('  12.   The Band  ')).to.be('The Band');
    });

    it('leaves normal names alone', function () {
      expect(fmt.cleanArtistName('10cc')).to.be('10cc');
      expect(fmt.cleanArtistName('Pink Floyd')).to.be('Pink Floyd');
    });

    it('defaults when missing, empty, or only decoration', function () {
      expect(fmt.cleanArtistName(undefined)).to.be(fmt.UNKNOWN_ARTIST);
      expect(fmt.cleanArtistName(null)).to.be(fmt.UNKNOWN_ARTIST);
      expect(fmt.cleanArtistName('')).to.be(fmt.UNKNOWN_ARTIST);
      expect(fmt.cleanArtistName('  - ')).to.be(fmt.UNKNOWN_ARTIST);
    });

    it('coerces non-strings instead of throwing', function () {
      expect(fmt.cleanArtistName(42)).to.be('42');
    });
  });

  describe('normalizeSongTitle', function () {
    it('removes the Shouting Fire prefix', function () {
      expect(fmt.normalizeSongTitle('[Shouting Fire] Artist - Song')).to.be('Artist - Song');
    });

    it('returns null for missing or empty titles', function () {
      expect(fmt.normalizeSongTitle(undefined)).to.be(null);
      expect(fmt.normalizeSongTitle(null)).to.be(null);
      expect(fmt.normalizeSongTitle('')).to.be(null);
      expect(fmt.normalizeSongTitle(123)).to.be(null);
      expect(fmt.normalizeSongTitle({})).to.be(null);
    });

    it('returns null when the prefix is all there was', function () {
      expect(fmt.normalizeSongTitle('[Shouting Fire] ')).to.be(null);
    });
  });

  describe('truncateForDiscord', function () {
    it('leaves short messages alone', function () {
      expect(fmt.truncateForDiscord('hello')).to.be('hello');
    });

    it('truncates to under the Discord limit and appends a warning', function () {
      const out = fmt.truncateForDiscord('x'.repeat(5000));
      expect(out.length).to.be.lessThan(fmt.MAX_DISCORD_MESSAGE_LENGTH + 1);
      expect(out).to.contain('Message truncated');
    });

    it('handles undefined/null', function () {
      expect(fmt.truncateForDiscord(undefined)).to.be('');
      expect(fmt.truncateForDiscord(null)).to.be('');
    });
  });

  describe('formatArtistSearchResults', function () {
    it('reports nothing found for empty or invalid results', function () {
      expect(fmt.formatArtistSearchResults('Nobody', [])).to.contain('anything matching "Nobody"');
      expect(fmt.formatArtistSearchResults('Nobody', undefined)).to.contain('anything matching "Nobody"');
    });

    it('groups albums under each artist', function () {
      const out = fmt.formatArtistSearchResults('a', [
        { Artist: 'A', Album: 'One' },
        { Artist: 'A', Album: 'Two' },
        { Artist: 'B', Album: 'Three' }
      ]);
      expect(out).to.contain('**A:** One, Two');
      expect(out).to.contain('**B:** Three');
    });

    it('does not throw on rows with missing Artist or Album', function () {
      const out = fmt.formatArtistSearchResults('a', [
        { Album: 'Orphan' },
        { Artist: 'A' },
        null
      ]);
      expect(out).to.contain('Unknown Artist');
      expect(out).to.contain('Orphan');
      expect(out).to.contain(fmt.UNKNOWN_ALBUM);
    });

    it('notes when results were capped at 50', function () {
      const rows = [];
      for (let i = 0; i < 50; i++) rows.push({ Artist: 'A' + i, Album: 'B' });
      expect(fmt.formatArtistSearchResults('a', rows)).to.contain('stopped at 50');
      expect(fmt.formatArtistSearchResults('a', rows.slice(0, 49))).to.not.contain('stopped at 50');
    });
  });

  describe('song history', function () {
    it('pushSong keeps the length constant and drops the oldest', function () {
      const history = ['1', '2', '3'];
      fmt.pushSong(history, '4');
      expect(history).to.eql(['2', '3', '4']);
    });

    it('formatLastPlayed skips blanks and counts songs', function () {
      const out = fmt.formatLastPlayed(['', '', 'A - B', 'C - D']);
      expect(out).to.contain('The last 2 songs played');
      expect(out).to.contain('A - B.');
      expect(out).to.contain('C - D.');
    });

    it('formatLastPlayed handles an empty history', function () {
      expect(fmt.formatLastPlayed(['', ''])).to.contain('The last 0 songs played');
    });
  });
});


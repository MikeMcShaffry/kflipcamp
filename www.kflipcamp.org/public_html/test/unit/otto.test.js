const expect = require('expect.js');

// otto.js requires config.json and library.js at load time. Stub library.js (database) so the
// module can be loaded in isolation; the Discord client is created but never logged in.
const libraryPath = require.resolve('../../library.js');
require.cache[libraryPath] = {
  id: libraryPath,
  filename: libraryPath,
  loaded: true,
  exports: { SearchByArtist: async function () { return []; } }
};

const otto = require('../../otto');
const hooks = otto.__test;

function makeFakeChannel() {
  const sent = [];
  return {
    sent,
    send: function (msg) {
      sent.push(msg);
      return Promise.resolve({ content: msg, edit: function () {}, author: { id: 'otto' } });
    }
  };
}

describe('otto.UpdateNowPlaying', function () {
  // discord.js starts sweep timers on construction; stop them so mocha can exit
  after(function () {
    hooks.destroy();
  });

  beforeEach(function () {
    hooks.reset();
  });

  it('does not throw for undefined, null, empty or non-string titles', function () {
    expect(function () { otto.UpdateNowPlaying(undefined, false); }).to.not.throwException();
    expect(function () { otto.UpdateNowPlaying(null, false); }).to.not.throwException();
    expect(function () { otto.UpdateNowPlaying('', false); }).to.not.throwException();
    expect(function () { otto.UpdateNowPlaying(42, true); }).to.not.throwException();
  });

  it('ignores a missing title without touching history or the channel', function () {
    const channel = makeFakeChannel();
    hooks.setListenerChannel(channel);
    otto.UpdateNowPlaying(undefined, false);
    expect(channel.sent.length).to.be(0);
    expect(hooks.getSongHistory().filter(function (s) { return s !== ''; }).length).to.be(0);
  });

  it('records songs in history, newest last, capped at 10', function () {
    for (let i = 1; i <= 12; i++) {
      otto.UpdateNowPlaying('Artist - Song ' + i, false);
    }
    const history = hooks.getSongHistory();
    expect(history.length).to.be(10);
    expect(history[0]).to.be('Artist - Song 3');
    expect(history[9]).to.be('Artist - Song 12');
  });

  it('does not record the same title twice in a row', function () {
    otto.UpdateNowPlaying('Artist - Song', false);
    otto.UpdateNowPlaying('Artist - Song', false);
    expect(hooks.getSongHistory().filter(function (s) { return s === 'Artist - Song'; }).length).to.be(1);
  });

  it('strips the [Shouting Fire] prefix', function () {
    otto.UpdateNowPlaying('[Shouting Fire] Artist - Song', false);
    expect(hooks.getSongHistory()[9]).to.be('Artist - Song');
  });

  it('announces in the listener channel when talking', function () {
    const channel = makeFakeChannel();
    hooks.setListenerChannel(channel);
    otto.UpdateNowPlaying('Artist - Song', false);
    expect(channel.sent.length).to.be(1);
    expect(channel.sent[0]).to.contain('Artist - Song');
  });

  it('stays quiet when there is no listener channel but still records history', function () {
    otto.UpdateNowPlaying('Artist - Song', false);
    expect(hooks.getSongHistory()[9]).to.be('Artist - Song');
  });

  it('resets the DJ intro when the stream changes', function () {
    otto.UpdateNowPlaying('Artist - Song', true);
    expect(hooks.getCurrentDJ()).to.be(otto.DefaultDJ);
    expect(hooks.getCurrentIntro()).to.be(otto.DefaultDJ + ' is playing');
  });
});


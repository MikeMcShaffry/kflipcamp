//
// ottoformat.js - pure helper functions used by otto.js (no Discord, config or I/O dependencies so they are easy to unit test)
//

const MAX_DISCORD_MESSAGE_LENGTH = 2000;
const UNKNOWN_ARTIST = 'Unknown Artist';
const UNKNOWN_ALBUM = 'Unknown Album';
const SEARCH_RESULT_LIMIT = 50;

//
// cleanArtistName(artist) - strips leading numbering/bullets ("1. ", "- ", "* ") and whitespace.
//   Always returns a non-empty string.
//
function cleanArtistName(artist) {
    if (artist === undefined || artist === null) {
        return UNKNOWN_ARTIST;
    }
    const cleaned = String(artist).trim().replace(/^(?:[\d]+\.\s*|[-*]+\s*)+/, '').trim();
    return cleaned || UNKNOWN_ARTIST;
}

//
// normalizeSongTitle(title) - returns a cleaned song title, or null if the title is missing/empty
//
function normalizeSongTitle(title) {
    if (typeof title !== 'string') {
        return null;
    }
    const cleaned = title.replace('[Shouting Fire] ', '');
    return cleaned.length === 0 ? null : cleaned;
}

//
// truncateForDiscord(text) - keeps a message under Discord's length limit
//
function truncateForDiscord(text) {
    const value = String(text === undefined || text === null ? '' : text);
    if (value.length < MAX_DISCORD_MESSAGE_LENGTH) {
        return value;
    }
    const tooLongWarning = '\n\n*Message truncated - too long for Discord*';
    return value.substring(0, MAX_DISCORD_MESSAGE_LENGTH - tooLongWarning.length) + tooLongWarning;
}

//
// formatArtistSearchResults(artist, rows) - builds the Discord reply for a library artist search.
//   rows is an array of { Artist, Album } and tolerates missing fields.
//
function formatArtistSearchResults(artist, rows) {
    if (!Array.isArray(rows) || rows.length === 0) {
        return `KFLIP doesn't seem to have anything matching "${artist}" in our library.`;
    }

    let results = 'Here are the artists and albums I found:\n';
    let currentArtist = '';
    let albumCount = 1;

    for (const row of rows) {
        const nextArtist = cleanArtistName(row && row.Artist);
        if (nextArtist !== currentArtist) {
            currentArtist = nextArtist;
            results += `\n**${nextArtist}:** `;
            albumCount = 1;
        }
        if (albumCount > 1) {
            results += ', ';
        }
        results += `${(row && row.Album) || UNKNOWN_ALBUM}`;
        ++albumCount;
    }

    if (rows.length === SEARCH_RESULT_LIMIT) {
        results += '\n\n**There are more, but I stopped at 50**\n';
    }
    return results;
}

//
// pushSong(history, song) - drops the oldest entry and appends the newest, keeping the array length constant
//
function pushSong(history, song) {
    history.shift();
    history.push(song);
    return history;
}

//
// formatLastPlayed(history) - builds the !last reply from a song history array (blank entries are skipped)
//
function formatLastPlayed(history) {
    const songs = history.filter(s => s !== '');
    return 'The last ' + songs.length + ' songs played:\n' + songs.map(s => s + '.\n').join('');
}

module.exports = {
    MAX_DISCORD_MESSAGE_LENGTH,
    UNKNOWN_ARTIST,
    UNKNOWN_ALBUM,
    cleanArtistName,
    normalizeSongTitle,
    truncateForDiscord,
    formatArtistSearchResults,
    pushSong,
    formatLastPlayed
};


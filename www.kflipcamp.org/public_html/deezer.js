//
// lastfm.js - Query LastFM to find album art
//
// COPYRIGHT (c) 2020 by Michael L. McShaffry - All rights reserved
//   NOTE: COPYRIGHT will be assigned to KFLIPCAMP as soon as the legal entity is created! 
//
// The source code contained herein is open source under the MIT licence

const https = require('https');


const config = require("./config.json").deezer;	

const Strings = {
    NoAlbumSummaryAvailable: "No album summary available."
}

let AlbumSummary = Strings.NoAlbumSummaryAvailable;
let AlbumImage = config.noAlbumImageAvailable;

let onAlbumInfoChange = null;

//
// Start - checks the configuration of lastfm
//
async function Start(_onAlbumInfoChange) {

    if (config.enabled) {
        console.log('INFO - deezer - starting Deezer module')

        onAlbumInfoChange = _onAlbumInfoChange;
        if (!onAlbumInfoChange) {
            console.log('WARNING - deezer - onAlbumInfoChange is not set');
        }
        
        console.log('INFO - deezer - module is started')
    }
}


//
// SetToUnkown() - Called when the album info is not available
//
function SetToUnknown() {
    if (lastAlbum)
        console.log(`INFO - deezer - no album info for ${lastArtist} - ${lastTrack} off ${lastAlbum}`);
    else
        console.log(`INFO - deezer - no album info for ${lastArtist} - ${lastTrack}`);
    let sendUpdate = false;

    //if (AlbumSummary !== Strings.NoAlbumSummaryAvailable) {
    //    AlbumSummary = Strings.NoAlbumSummaryAvailable;
    //    sendUpdate = true;
    //}

    if (AlbumImage !== config.noAlbumImageAvailable) {
        AlbumImage = config.noAlbumImageAvailable;
        sendUpdate = true;
    }

    if (sendUpdate) {
        if (onAlbumInfoChange) {
            onAlbumInfoChange(AlbumSummary, AlbumImage);
        }
    }
}

//
// UpdateNowPlaying - accepts the song title in 'artist - song - album' format and acquires details about the album from lastfm
//

// Builds a Deezer search URL. Artist and track are sent lower case.
//   plain = false: artist:"x" track:"y"      (fielded search)
//   plain = true:  x y                       (keyword search)
function BuildQuery(params, plain) {
    const qs = ['artist', 'track']
        .filter(key => params && params[key])
        .map(key => {
            const value = String(params[key]).replace(/"/g, '').toLowerCase();
            return plain ? value : `${key}:"${value}"`;
        })
        .join(' ');

    return 'https://api.deezer.com/search?q=' + encodeURIComponent(qs);
}

// Cleans library metadata for the keyword search: drops "(...)" / "[...]" tags,
// a leading "The", and punctuation that confuses Deezer (* ; & ,)
function CleanForSearch(text) {
    return String(text || '')
        .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
        .replace(/[*;&,]/g, ' ')
        .replace(/^\s*the\s+/i, '')
        .replace(/\s+/g, ' ')
        .trim();
}

// Splits a name into comparable lower case tokens (ignores "the" and "and")
function NameTokens(name) {
    return String(name || '')
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter(t => t.length > 1 && t !== 'the' && t !== 'and');
}

// Fraction (0..1) of our words that also appear in Deezer's name
// (tolerates "The ...", "Boys/Boyz", "Shaw, Robert Chorale" ordering, and extra collaborators)
function WordMatchScore(ours, theirs) {
    const o = NameTokens(ours);
    const t = NameTokens(theirs);
    if (o.length === 0 || t.length === 0) {
        return 0;
    }
    return o.filter(x => t.includes(x)).length / o.length;
}

// Does Deezer's artist plausibly match ours? At least half of our words must appear in theirs.
// A one-word artist (e.g. "King", "Fisher") is much more ambiguous, so it must match the whole
// name instead ("B.B. King" and "Eddie Fisher" are different artists).
function ArtistMatches(ours, theirs) {
    const ourWords = NameTokens(ours);
    if (ourWords.length === 1) {
        const theirAll = String(theirs || '').toLowerCase().split(/[^a-z0-9]+/).filter(w => w && w !== 'the' && w !== 'and');
        return theirAll.length === 1 && theirAll[0] === ourWords[0];
    }
    return WordMatchScore(ours, theirs) >= 0.5;
}

// Keeps only results whose artist (and, if given, track) plausibly match ours (at least half
// the words each), then, when we know the album, orders them so the best album word match comes first.
// The album is a preference, not a requirement: library album names often differ from Deezer's
// (deluxe editions, compilations), so a poor album match is never discarded on its own.
function RankResults(body, artist, album, requireArtist, track) {
    try {
        const json = JSON.parse(body);
        let data = json.data || [];
        if (requireArtist) {
            data = data.filter(d => d.artist && ArtistMatches(artist, d.artist.name));
            if (track) {
                // Also require our (cleaned) track words in Deezer's title: at least half,
                // but all of them when the title is only one or two words (half of two is too lax)
                const ourTrack = CleanForSearch(track);
                const needed = NameTokens(ourTrack).length <= 2 ? 1 : 0.5;
                data = data.filter(d => WordMatchScore(ourTrack, d.title) >= needed);
            }
        }
        if (album) {
            const scored = data.map((d, i) => ({ d, i, s: d.album ? WordMatchScore(album, d.album.title) : 0 }));
            scored.sort((a, b) => (b.s - a.s) || (a.i - b.i));   // stable: Deezer order breaks ties
            data = scored.map(x => x.d);
        }
        json.data = data;
        return JSON.stringify(json);
    } catch (err) {
        return '';
    }
}

let lastArtist = '';
let lastAlbum = '';
let lastTrack = '';

async function UpdateNowPlaying(title) {
    let allParts = null;

    try {
        if (config.enabled === false) {
            return;
        }

        title = title.replace('[Shouting Fire]', '');
        lastAlbum = '';   // not every title carries an album

        let query = null;
        title = title.replace(/\"/g,"");     // remove all internal quotes with nothing

        let hasAlbum = title.match(/\s*(.+) - (.+) off *(.+)*$/);
        
        // OutputNowPlaying script sends title string like - "The Beatles - All Together Now off *The Yellow Submarine*"
        if (hasAlbum && hasAlbum.length === 4) {
            lastArtist = hasAlbum[1];
            lastTrack = hasAlbum[2];
            lastAlbum = hasAlbum[3];

            lastAlbum = lastAlbum.replace(/\*/g,"");     // remove all internal quotes with nothing

            query = BuildQuery({ artist: lastArtist, track: lastTrack });
            console.log('Sending query ' + query);
        }
        else
        {
            // Some metadata looks like "All Together Now by The Beatles off *The Yellow Submarine*"
            hasAlbum = title.match(/\s*(.+) by (.+) off *(.+)*$/);
            if (hasAlbum && hasAlbum.length === 4) {
                lastTrack = hasAlbum[1];
                lastArtist = hasAlbum[2];
                lastAlbum = hasAlbum[3];

                lastAlbum = lastAlbum.replace(/\*/g, "");     // remove all internal quotes with nothing

                query = BuildQuery({ artist: lastArtist, track: lastTrack });
                console.log('Sending query ' + query);
            } else {
                let hasOnlyTitle = title.match(/(.+) - (.+)$/);
                if (hasOnlyTitle && hasOnlyTitle.length === 3) {
                    lastArtist = hasOnlyTitle[1];
                    lastTrack = hasOnlyTitle[2];

                    query = BuildQuery({ artist: lastArtist, track: lastTrack });
                    console.log('Sending query ' + query);
                }
            }
        }
        
        if (!query) {
            SetToUnknown();
            return;
        }
        
        let body = await FetchBody(query);
        if (HasResults(body)) {
            // Exact search: trust the artist, but prefer the album that best matches ours
            body = RankResults(body, lastArtist, lastAlbum, false);
        } else {
            // Fielded search needs exact Deezer metadata; fall back to a cleaned-up keyword search
            const plain = BuildQuery({ artist: CleanForSearch(lastArtist), track: CleanForSearch(lastTrack) }, true);
            console.log('Sending fallback query ' + plain);
            // Keep only results whose artist and track plausibly match ours, preferring a matching album
            body = RankResults(await FetchBody(plain), lastArtist, lastAlbum, true, lastTrack);
        }
        ParseDeezerAlbumInfo(body);
    } catch (err) {
        console.log('ERROR - deezer - exception in UpdateNowPlaying - ' + err.message);
        SetToUnknown();
    }
}

function HasResults(body) {
    try {
        const json = JSON.parse(body);
        return !!(json && json.data && json.data.length > 0);
    } catch (err) {
        return false;
    }
}

// Resolves with the response body text; resolves with '' on timeout or error
function FetchBody(url) {
    return new Promise(resolve => {
        const get = httpGet || https.get;
        const req = get(url, function (res) {
            const chunks = [];
            res.on('data', chunk => chunks.push(chunk));
            res.on('end', () => resolve(Buffer.concat(chunks).toString()));
        });
        req.setTimeout(5000, function () {
            console.log('WARNING - deezer - Request timeout after 5 seconds');
            req.destroy();
            resolve('');
        });
        req.on('error', function (e) {
            console.log('ERROR - deezer - error calling GET api.deezer.com - ' + e.message);
            resolve('');
        });
    });
}

//
// ParseLastFmAlbumInfo(albumInfoJson) - parses the album info and saves the mega album cover (usually 300x300 - so not so mega, really), 
//

const ImageSizeScore = {
    "mega": 10,
    "extralarge": 9,
    "large": 8,
    "medium": 7,
    "small": 6
}

function ParseDeezerAlbumInfo(deezerJson) {

// Error return is
// { "error": 6, "message": "Album not found", "links": [] }


// Format for normal return is 
//    {
//        "data": [
//        {
//            "id": 445997982,
//            "readable": true,
//            "title": "I Need A Dollar",
//            "title_short": "I Need A Dollar",
//            "title_version": "",
//            "isrc": "US2S71045001",
//            "link": "https://www.deezer.com/track/445997982",
//            "duration": 243,
//            "rank": 780439,
//            "explicit_lyrics": false,
//            "explicit_content_lyrics": 0,
//            "explicit_content_cover": 0,
//            "preview": "https://cdnt-preview.dzcdn.net/api/1/1/5/d/f/0/5df6516a1974846259d6ea0586a93a77.mp3?hdnea=exp=1798568352~acl=/api/1/1/5/d/f/0/5df6516a1974846259d6ea0586a93a77.mp3*~data=user_id=0,application_id=42~hmac=0a71eec6641778a35bcc776d66e8af755e4cb5401a7ed6243f90f633c51aabdc",
//            "md5_image": "d43f664e66b16ac6d017df449c61f0d2",
//            "artist": {
//                "id": 10183,
//                "name": "Aloe Blacc",
//                "link": "https://www.deezer.com/artist/10183",
//                "picture": "https://api.deezer.com/artist/10183/image",
//                "picture_small": "https://cdn-images.dzcdn.net/images/artist/9c32944158f7eb8870785258e84313ff/56x56-000000-80-0-0.jpg",
//                "picture_medium": "https://cdn-images.dzcdn.net/images/artist/9c32944158f7eb8870785258e84313ff/250x250-000000-80-0-0.jpg",
//                "picture_big": "https://cdn-images.dzcdn.net/images/artist/9c32944158f7eb8870785258e84313ff/500x500-000000-80-0-0.jpg",
//                "picture_xl": "https://cdn-images.dzcdn.net/images/artist/9c32944158f7eb8870785258e84313ff/1000x1000-000000-80-0-0.jpg",
//                "tracklist": "https://api.deezer.com/artist/10183/top?limit=50",
//                "type": "artist"
//            },
//            "album": {
//                "id": 54302092,
//                "title": "Good Things",
//                "cover": "https://api.deezer.com/album/54302092/image",
//                "cover_small": "https://cdn-images.dzcdn.net/images/cover/d43f664e66b16ac6d017df449c61f0d2/56x56-000000-80-0-0.jpg",
//                "cover_medium": "https://cdn-images.dzcdn.net/images/cover/d43f664e66b16ac6d017df449c61f0d2/250x250-000000-80-0-0.jpg",
//                "cover_big": "https://cdn-images.dzcdn.net/images/cover/d43f664e66b16ac6d017df449c61f0d2/500x500-000000-80-0-0.jpg",
//                "cover_xl": "https://cdn-images.dzcdn.net/images/cover/d43f664e66b16ac6d017df449c61f0d2/1000x1000-000000-80-0-0.jpg",
//                "md5_image": "d43f664e66b16ac6d017df449c61f0d2",
//                "tracklist": "https://api.deezer.com/album/54302092/tracks",
//                "type": "album"
//            },
//            "type": "track"
//        }
//    ],
//        "total": 1
//    }
    
    
    

    try {
        var deezerResults = JSON.parse(deezerJson);
        if (!deezerResults) {
            SetToUnknown();
            return;
        }

        if (deezerResults.error) {
            console.log(`ERROR - deezer - Deezer returned an error - ${deezerResults.error}`);
            SetToUnknown();
            return;
        }

        let albumInfo = null;

        if (deezerResults.data && deezerResults.data.length > 0 && deezerResults.data[0].album) {
            albumInfo = deezerResults.data[0].album;
        } else {
            SetToUnknown();
            return;
        }

        AlbumImage = config.noAlbumImageAvailable;
        if (!albumInfo.cover_big && !albumInfo.cover_medium && !albumInfo.cover_small) {
            SetToUnknown();
            return;
        }

        if (albumInfo.cover_big)
            AlbumImage = albumInfo.cover_big;
        else if (albumInfo.cover_medium)
            AlbumImage = albumInfo.cover_medium;
        else if (albumInfo.cover_small)
            AlbumImage = albumInfo.cover_small;

        if (lastAlbum)
            console.log(`Deezer found album image for ${lastArtist} - ${lastTrack} off ${lastAlbum}`);
        else
            console.log(`Deezer found album image for ${lastArtist} - ${lastTrack}`);
        
        if (onAlbumInfoChange) {
            onAlbumInfoChange(AlbumSummary, AlbumImage);
        }
    }
    catch (err) {
        console.log('ERROR - deezer - Exception in parseDeezerAlbumInfo', err);
        SetToUnknown();
    }
}


// Allow tests to replace http.get without stub libraries.
let httpGet = null;


if (!module.exports.Start) {
    module.exports.Start = Start;
    module.exports.UpdateNowPlaying = UpdateNowPlaying;
    module.exports.Enabled = config.enabled;

    module.exports.AlbumSummary = function() { return AlbumSummary; }
    module.exports.AlbumImage = function() { return AlbumImage; }

    // Test hooks (not used by production code)
    module.exports.__test = {
        ParseDeezerAlbumInfo,
        BuildQuery,
        CleanForSearch,
        WordMatchScore,
        ArtistMatches,
        RankResults,
        setHttpGet: function(fn) { httpGet = fn; },
        setEnabled: function(enabled) { config.enabled = enabled; }
    };
}

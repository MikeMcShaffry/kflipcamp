//
// lastfm.js - Query LastFM to find album art
//
// COPYRIGHT (c) 2020 by Michael L. McShaffry - All rights reserved
//   NOTE: COPYRIGHT will be assigned to KFLIPCAMP as soon as the legal entity is created! 
//
// The source code contained herein is open source under the MIT licence

const http = require('http');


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

function BuildQuery(params) {
    const qs = ['artist', 'track', 'album']
        .filter(key => params && params[key])
        .map(key => `${key}:"${String(params[key]).replace(/"/g, '')}"`)
        .join(' ');

    return 'http://api.deezer.com/search?q=' + encodeURIComponent(qs);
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

        let query = null;
        title = title.replace(/\"/g,"");     // remove all internal quotes with nothing

        let hasAlbum = title.match(/\s*(.+) - (.+) off *(.+)*$/);
        
        // OutputNowPlaying script sends title string like - "The Beatles - All Together Now off *The Yellow Submarine*"
        if (hasAlbum && hasAlbum.length === 4) {
            lastArtist = hasAlbum[1];
            lastTrack = hasAlbum[2];
            lastAlbum = hasAlbum[3];

            lastAlbum = lastAlbum.replace(/\*/g,"");     // remove all internal quotes with nothing

            query = `${BuildQuery({ artist: lastArtist, album: lastAlbum })}`;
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

                query = `${BuildQuery( { artist: lastArtist, album: lastAlbum })}`;
                console.log('Sending query ' + query);
            } else {
                let hasOnlyTitle = title.match(/(.+) - (.+)$/);
                if (hasOnlyTitle && hasOnlyTitle.length === 3) {
                    lastArtist = hasOnlyTitle[1];
                    lastTrack = hasOnlyTitle[2];

                    query = `${BuildQuery({ artist: lastArtist, track: lastTrack })}`;
                    console.log('Sending query ' + query);
                }
            }
        }
        
        if (!query) {
            SetToUnknown();
            return;
        }
        
        var url = query;

        const get = httpGet || http.get;
        var req = get(url,
            function (res) {
                //console.log('STATUS: ' + res.statusCode);
                //console.log('HEADERS: ' + JSON.stringify(res.headers));

                // Buffer the body entirely for processing as a whole.
                var bodyChunks = [];
                res.on('data',
                    function (chunk) {
                        // You can process streamed parts here...
                        bodyChunks.push(chunk);
                    }).on('end',
                        function () {
                            var body = Buffer.concat(bodyChunks);

                            ParseDeezerAlbumInfo(body.toString());
                            //console.log(`Album image is set to ${AlbumImage}`);

                            //console.log('BODY: ' + body);
                        });
            });

        // Add timeout to prevent hanging requests
        req.setTimeout(5000, function() {
            console.log('WARNING - deezer - Request timeout after 5 seconds');
            req.destroy();
            SetToUnknown();
        });

        req.on('error',
            function (e) {
                console.log('ERROR - deezer - error returned from calling GET https://api.deezer.com/ - ' + e.message);
                SetToUnknown();
            });
    } catch (err) {
        console.log('ERROR - deezer - exception in UpdateNowPlaying - ' + err.message);
    }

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
        setHttpGet: function(fn) { httpGet = fn; },
        setEnabled: function(enabled) { config.enabled = enabled; }
    };
}

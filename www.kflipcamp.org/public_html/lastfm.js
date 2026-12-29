//
// lastfm.js - Query LastFM to find album art
//
// COPYRIGHT (c) 2020 by Michael L. McShaffry - All rights reserved
//   NOTE: COPYRIGHT will be assigned to KFLIPCAMP as soon as the legal entity is created! 
//
// The source code contained herein is open source under the MIT licence

const http = require('http');


const config = require("./config.json").lastfm;	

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
        console.log('INFO - lastfm - starting LastFM module')
        onAlbumInfoChange = _onAlbumInfoChange;
        if (!onAlbumInfoChange) {
            console.log('WARNING - lastfm - onAlbumInfoChange is not set');
        }
        
        console.log('INFO - lastfm - module is started')
    }
}


//
// SetToUnkown() - Called when the album info is not available
//
function SetToUnknown() {
    console.log(`INFO - lastfm - no album info for artist ${lastArtist} off ${lastAlbum}`);
    let sendUpdate = false;

    if (AlbumSummary !== Strings.NoAlbumSummaryAvailable) {
        AlbumSummary = Strings.NoAlbumSummaryAvailable;
        sendUpdate = true;
    }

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

function BuildQuery(method, params) {
    const qs = new URLSearchParams(Object.assign({ method: method, api_key: config.apikey }, params, { format: 'json' }));
    return 'http://ws.audioscrobbler.com/2.0/?' + qs.toString();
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

            query = `${BuildQuery('album.getinfo', { artist: lastArtist, album: lastAlbum })}`;
            //console.log('Sending query ' + query);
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

                query = `${BuildQuery('album.getinfo', { artist: lastArtist, album: lastAlbum })}`;
                //console.log('Sending query ' + query);
            } else {
                let hasOnlyTitle = title.match(/(.+) - (.+)$/);
                if (hasOnlyTitle && hasOnlyTitle.length === 3) {
                    lastArtist = hasOnlyTitle[1];
                    lastTrack = hasOnlyTitle[2];

                    query = `${BuildQuery('track.getinfo', { artist: lastArtist, track: lastTrack })}`;
                    //console.log('Sending query ' + query);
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

                            ParseLastFmAlbumInfo(body.toString());
                            //console.log(`Album image is set to ${AlbumImage}`);

                            //console.log('BODY: ' + body);
                        });
            });

        // Add timeout to prevent hanging requests
        req.setTimeout(5000, function() {
            console.log('WARNING - lastfm - Request timeout after 5 seconds');
            req.destroy();
            SetToUnknown();
        });

        req.on('error',
            function (e) {
                console.log('ERROR - lastfm - error returned from calling GET http://ws.audioscrobbler.com/ - ' + e.message);
                SetToUnknown();
            });
    } catch (err) {
        console.log('ERROR - lastfm - exception in UpdateNowPlaying - ' + err.message);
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

function ParseLastFmAlbumInfo(lastFmJson) {

// Error return is
// { "error": 6, "message": "Album not found", "links": [] }


// Format for normal return is 
//   {
//   	"album": {
//   		"name": "The Dark Side Of The Moon",
//   		"artist": "Pink Floyd",
//   		"mbid": "9290923d-3b97-45ab-aac1-4880980c72ed",
//   		"url": "https://www.last.fm/music/Pink+Floyd/The+Dark+Side+Of+The+Moon",
//   		"image": [{
//   			"#text": "<- link ->",
//   			"size": "small"
//   		}, {
//   			"#text": "<- link ->",
//   			"size": "medium"
//   		}, {
//   			"#text": "<- link ->",
//   			"size": "large"
//   		}, {
//   			"#text": "<- link ->",
//   			"size": "extralarge"
//   		}, {
//   			"#text": "<- link ->",
//   			"size": "mega"
//   		}, {
//   			"#text": "<- link ->",
//   			"size": ""
//   		}],
//   		"listeners": "1240309",
//   		"playcount": "40382916",
//   		"tracks": {
//   			"track": []
//   		},
//   		"tags": {
//   			"tag": [
//   			{
//   				"name": "Progressive rock",
//   				"url": "https://www.last.fm/tag/Progressive+rock"
//   			}, 
//   			...
//   			]
//   		},
//   		"wiki": {
//   			"published": "20 Aug 2008, 09:44",
//   			"summary": "...",
//   			"content": "..."
//   		}
//   	}
//   }


    try {
        var lastFmResults = JSON.parse(lastFmJson);
        if (!lastFmResults) {
            SetToUnknown();
            return;
        }

        if (lastFmResults.error) {
            console.log(`ERROR - lastfm - LastFM returned an error - ${lastFmResults.error}`);
            SetToUnknown();
            return;
        }

        let albumInfo = null;
        
        if (lastFmResults.album) {
            albumInfo = lastFmResults.album;
        } else if (lastFmResults.track && lastFmResults.track.album) {
            albumInfo = lastFmResults.track.album;
        } else {
            SetToUnknown();
            return;
        }


        // See if there is a summary available
        if (albumInfo.wiki && albumInfo.wiki.summary) {
            AlbumSummary = albumInfo.wiki.summary;
        }
        else {
            AlbumSummary = Strings.NoAlbumSummaryAvailable;
        }

        // See if there is an image available - iterate through the image links and choose the best size


        AlbumImage = config.noAlbumImageAvailable;
        if (!albumInfo.image) {
            SetToUnknown();
            return;
        }

        let bestScoreSoFar = 0;

        for (var i = 0; i < albumInfo.image.length; ++i) {
            let image = albumInfo.image[i];

            if (image['#text'].length > 0 && Object.keys(ImageSizeScore).includes(image.size)) {
                if (bestScoreSoFar < ImageSizeScore[image.size]) {
                    bestScoreSoFar = ImageSizeScore[image.size];
                    AlbumImage = image['#text'];
                }
                else if (bestScoreSoFar === 0) {
                    // Covers the unknown, unsized link
                    bestScoreSoFar = 1;
                    AlbumImage = image['#text'];
                }
            }
        }

        //console.log(`LastFM found album image for artist ${lastArtist} off ${lastAlbum}`);
        if (onAlbumInfoChange) {
            onAlbumInfoChange(AlbumSummary, AlbumImage);
        }
    }
    catch (err) {
        console.log('ERROR - lastfm - Exception in parseLastFmAlbumInfo', err);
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
        ParseLastFmAlbumInfo,
        setHttpGet: function(fn) { httpGet = fn; },
        setEnabled: function(enabled) { config.enabled = enabled; }
    };
}

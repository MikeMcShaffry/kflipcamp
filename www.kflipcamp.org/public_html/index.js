//
// index.js - Entry point for the kflipcamp.org web site
//
// COPYRIGHT (c) 2020 by Michael L. McShaffry - All rights reserved
//   NOTE: COPYRIGHT will be assigned to KFLIPCAMP as soon as the legal entity is created! 
//
// The source code contained herein is open source under the MIT license, with the EXCEPTION of embedded passwords and authentication keys.

console.log('INFO - Starting kflipcamp server...');

// Setup basic express server
const { createApp } = require('./app');
const bodyParser = require('body-parser');
const moment = require('moment');
const cookieParser = require('cookie-parser');
const session = require('express-session');
const express = require('express');

const path = require('path');

// Socket.io listens on port 3000 (or configured environment variable) for events like the song or DJ calendar changing
const port = process.env.PORT || 3000;

const config = require('./config.json').studio;
const session_secret = require('./config.json').session_secret;

const events = require('./events.js');
const icecastInfo = require('./icecastinfo.js');
const otto = require('./otto.js');
const library = require('./library.js');
const lastfm = require('./lastfm.js');
const deezer = require('./deezer.js');
const archive = require('./archive.js');
const patreon = require('./patreon.js');

// Create express app using shared factory (routes/middleware are defined in app.js)
const { app, setStreamInfo } = createApp({
    config,
    sessionSecret: session_secret,
    library,
    events,
    lastfm,
    patreon
});

// Create HTTP server with Express app and Socket.io
const server = require('http').createServer(app);
const { Server } = require('socket.io');
const io = new Server(server, {
    path: '/socket.io/',
    serveClient: true,
    transports: ['websocket', 'polling'],
    cors: {
        origin: "*",
        methods: ["GET", "POST"],
        credentials: false
    },
    pingTimeout: 60000,
    pingInterval: 25000
});

// Tracks whether all background modules have finished initializing
let modulesReady = false;

// Stores the last title information from icecast stats - it is in the form of artist - song - album
let streamInfo = null;

//
// updateKflipListenerCount(listeners) - emits the number of current listeners to any connected browser
//
let lastReportedKflipListeners = 0;
function updateKflipListenerCount(listeners) {
    lastReportedKflipListeners = listeners;
    io.emit('listeners',
        {
            count: lastReportedKflipListeners
        });
}


//
// onAlbumInfoChange - called by the lastfm.js module whenever the album info changes - it emits the new album info to all connected browsers
//
var albumInfo = null;
function onAlbumInfoChange(albumSummary, albumImage) {

    albumInfo = { summary: albumSummary, image: albumImage };
    io.emit('albuminfo',
        {
            username: 'KFLIP',
            message: albumInfo
        });
}



//
// onScheduleChange - called by the events.js module whenever the schedule cahnges - it emits the new schedule to all connected browsers
//
var kflipShowString = null;
function onScheduleChange(calendarId, eventList) {

    kflipShowString = JSON.stringify(eventList);
    io.emit('schedule',
        {
            username: 'KFLIP',
            calendarId: calendarId,
            message: kflipShowString
        });
}

function onStartEvent(event) {
    archive.OnStartEvent(event);
    otto.EngineeringLogEntry(`Recording just started for ${event.summary}`)
}

function onEndEvent(event) {
    archive.OnEndEvent(event);
    otto.EngineeringLogEntry(`Recording ended for ${event.summary}`)
}

function addToEngineeringLog(logMessage) {
    otto.EngineeringLogEntry(logMessage)
}

function messageListenerChannel(message, important) {
    otto.SendToListnerChannel(message, important);
}


// onSomethingNewPlaying() - called by icecastinfo.js whenever a stream change happens or something new is playing
//
function onSomethingNewPlaying(newStreamInfo, listenerCount, streamChanged) {

    // When nothing is broadcasting, icecastinfo passes null - substitute a safe placeholder
    streamInfo = newStreamInfo || { title: 'Dead air', listeners: 0 };
    if (!streamInfo.title) {
        streamInfo.title = 'Unknown';
    }
    listenerCount = listenerCount || 0;
    // keep app-level state in sync so /nowplaying/title works consistently
    if (setStreamInfo) {
        setStreamInfo(streamInfo);
    }

    archive.AddToLog(streamInfo.title);

    console.log('INFO - Now playing [' + streamInfo.title + '] Listeners [' + listenerCount + ']');
    io.emit('nowplaying', { stream: streamInfo });

    if (otto.Enabled) {
        otto.UpdateNowPlaying(streamInfo.title, streamChanged);
    }

    if (lastfm.Enabled) {
        lastfm.UpdateNowPlaying(streamInfo.title);
    }
    else if (deezer.Enabled) {
        deezer.UpdateNowPlaying(streamInfo.title);
    }
}

let shoutingFireListeners = 0;
function onShoutingFireUpdated(shoutingFireListenerCallback) {
    shoutingFireListeners = shoutingFireListenerCallback;
    io.emit('shoutingfire', { listeners: shoutingFireListeners });
}

let currentDj = '';
function onCurrentDjChanged(newDj) {
    currentDj = newDj;
    io.emit('newdj', currentDj);
}


let phoneDisplayed = false;
function onPhoneDisplayChanged(phoneOn) {
    phoneDisplayed = phoneOn;

    io.emit('phone', { displayed: phoneDisplayed, number: config.phone });
};

function delay(time) {
    return new Promise(resolve => setTimeout(resolve, time));
}

// NOTE: Express routes (static, /health, /nowplaying/*, /search, /archive, /auth/*)
// are now configured in app.js via createApp().

//
// initializeModules - Initialize all application modules before starting the server
//
async function initializeModules() {
    try {
        console.log('INFO - Starting server initialization...');

        console.log('INFO - Starting otto...');
        try {
            // Add timeout for Otto startup
            const ottoTimeout = new Promise((_, reject) =>
                setTimeout(() => reject(new Error('Otto startup timeout')), 10000)
            );
            
            await Promise.race([
                otto.Start(onCurrentDjChanged, onPhoneDisplayChanged),
                ottoTimeout
            ]);
            
            let waitingLoops = 0;
            while (!otto.IsReady() && waitingLoops < 5) {
                await delay(1000);
                ++waitingLoops;
            }
            
            if (!otto.IsReady()) {
                console.log('WARNING - Otto could not initialize within timeout, continuing without Discord bot');
            } else {
                console.log('INFO - Otto started successfully');
                currentDj = otto.CurrentDJ;
            }
        } catch (ottoError) {
            console.log('WARNING - Otto startup failed:', ottoError.message, '- continuing without Discord bot');
        }
        
        console.log('INFO - Starting archive...');
        await archive.Start(events.AddDetails, messageListenerChannel);
        
        console.log('INFO - Starting events...');
        events.Start(onScheduleChange, onStartEvent, onEndEvent, addToEngineeringLog);
        
        console.log('INFO - Starting icecast info...');
        icecastInfo.Start(onSomethingNewPlaying, updateKflipListenerCount);
        icecastInfo.CheckShoutingFire(onShoutingFireUpdated);
        
        console.log('INFO - Starting library...');
        await library.Start();
        
        await lastfm.Start(onAlbumInfoChange);
        await deezer.Start(onAlbumInfoChange);
        
        console.log("INFO - ")
        
        console.log('INFO - All modules initialized successfully');
        modulesReady = true;
    }
    catch (err) {
        console.log('CRITICAL ERROR - Exception during module initialization', err);
        // Leave modulesReady as false; do not throw so the process stays up
    }
}

//
// startServer - Start the HTTP server and kick off module initialization in the background
//
async function startServer() {
    console.log('INFO - Starting server startup sequence...');

    // Start listening immediately so /health and static content work even if modules are still initializing
    server.listen(port, () => {
        console.log(`INFO - server listening - port ${port}`);
        console.log('INFO - Server is now ready to accept connections (modules may still be initializing)');
    });

    // Fire-and-forget module initialization; errors are logged inside initializeModules
    initializeModules();
}

// Start the application
startServer();


//
// io.on('connection') - A browser will initiate a connection to the web site to listen for events like the song or calendar changing
//
io.on('connection',
    (socket) => {

        // The moment they connect we will send them the kflip DJ schedule, and nowPlaying and listener information
        if (kflipShowString) {

            socket.emit('schedule',
                {
                    username: 'KFLIP',
                    message: kflipShowString
                });
        }

        if (albumInfo) {
            socket.emit('albuminfo',
                {
                    username: 'KFLIP',
                    message: albumInfo
                });
        }


        if (streamInfo) {
            socket.emit('nowplaying', { stream: streamInfo });
            socket.emit('listeners', { count: streamInfo.listeners });
        }

        if (shoutingFireListeners) {
            socket.emit('shoutingfire', { listeners: shoutingFireListeners });
        }

        socket.emit('newdj', currentDj);
        socket.emit('phone', { displayed: phoneDisplayed, number: config.phone });

    });


//
// Avoids the process shutting down due to an unhandled promise rejection or unhandled exceptions
//
process.on('unhandledRejection', error => {
    console.log('CRITICAL ERROR - unhandledRejection', error);
});


process.on('uncaughtException', error => {
    console.log('CRITICAL ERROR - unchaughtException ', error);
});



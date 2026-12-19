const svg = document.getElementById("field");

const SPIELRAND = 50;
const DURCHMESSER = 50;

let mouthPhase = 0;

let fieldWidth = 1800;
let fieldHeight = 950;
let gameStarted = false;
const profileScreen = document.getElementById("profile-screen");
const profileNameInput = document.getElementById("player-name");
const profileColorInput = document.getElementById("player-color");
const profilePreview = document.getElementById("profile-preview");
const profileContinue = document.getElementById("profile-continue");
const profileError = document.getElementById("profile-error");
const introScreen = document.getElementById("intro-screen");
const introScore = document.getElementById("intro-score");
const introComparison = document.getElementById("intro-comparison");
const readyButton = document.getElementById("ready-button");
const startButton = document.getElementById("start-button");
const closeButton = document.getElementById("close-button");
const quitButton = document.getElementById("quit-button");

let playerName = "";
let playerColor = profileColorInput.value;
let lobbyStatus = null;
let localReady = false;
let joinedLobby = false;
let joinRequested = false;
let pendingReady = false;
let multiplayerStartRequested = false;

const multiplayerUrl =
    window.MULTIPLAYER_URL || window.location.origin;
const multiplayerSocket = window.io ? window.io(multiplayerUrl) : null;

function updateLobbyControls() {
    if (!multiplayerSocket || !multiplayerSocket.connected) {
        readyButton.textContent = "Bereit melden";
        readyButton.disabled = false;
        startButton.textContent = "Einzelspiel starten";
        startButton.disabled = false;
        return;
    }

    if (lobbyStatus && lobbyStatus.started) {
        readyButton.textContent = "Bereit";
        readyButton.disabled = true;
        startButton.textContent = "Spiel läuft";
        startButton.disabled = true;
        return;
    }

    readyButton.textContent = localReady ? "Bereit" : "Bereit melden";
    readyButton.disabled = localReady || !joinedLobby;
    startButton.textContent = "Spiel starten";
    startButton.disabled = !lobbyStatus || !lobbyStatus.can_start;
}

if (multiplayerSocket) {
    multiplayerSocket.on("connect", () => {
        console.log("Mit Multiplayer-Server verbunden:", multiplayerUrl);
        if (playerName && !joinedLobby && !joinRequested) {
            multiplayerSocket.emit("lobby_join", {
                name: playerName,
                color: playerColor
            });
            joinRequested = true;
        }
        multiplayerSocket.emit("lobby_status_request");
    });

    multiplayerSocket.on("disconnect", () => {
        joinedLobby = false;
        joinRequested = false;
        localReady = false;
        pendingReady = false;
        multiplayerStartRequested = false;
        lobbyStatus = null;
    });

    multiplayerSocket.on("connect_error", (error) => {
        console.error("Verbindung zum Multiplayer-Server fehlgeschlagen:", error);
        const lobbyStatusText = document.getElementById("lobby-status-text");
        if (lobbyStatusText) {
            lobbyStatusText.textContent =
                "Keine Verbindung zum Multiplayer-Server.";
        }
        lobbyStatus = null;
        joinedLobby = false;
        readyButton.textContent = "Bereit melden";
        readyButton.disabled = false;
        startButton.textContent = "Einzelspiel starten";
        startButton.disabled = false;
    });

    multiplayerSocket.on("game_state", (state) => {
        renderMultiplayerState(state);
    });

    multiplayerSocket.on("lobby_status", (status) => {
        lobbyStatus = status;
        const lobbyStatusText = document.getElementById("lobby-status-text");
        if (lobbyStatusText) {
            lobbyStatusText.textContent =
                `${status.player_count}/${status.maximum_players} Spieler bereit: ` +
                `${status.ready_players}/${status.player_count}`;
        }
        updateLobbyControls();

        if (
            status.can_start &&
            !status.started &&
            !multiplayerStartRequested
        ) {
            multiplayerStartRequested = true;
            multiplayerSocket.emit("lobby_start");
        }
    });

    multiplayerSocket.on("lobby_joined", (result) => {
        console.log("Lobby-Beitritt erfolgreich:", result.player);
        joinedLobby = true;
        joinRequested = false;
        if (pendingReady) {
            pendingReady = false;
            localReady = true;
            multiplayerSocket.emit("lobby_ready", { ready: true });
        }
        updateLobbyControls();
    });

    multiplayerSocket.on("lobby_ready_updated", (result) => {
        if (result.player && result.player.ready) {
            localReady = true;
        }
        updateLobbyControls();
    });

    multiplayerSocket.on("lobby_started", () => {
        gameStarted = true;
        introScreen.hidden = true;
        quitButton.hidden = false;
    });

    multiplayerSocket.on("lobby_error", (error) => {
        console.error(error.error || "Lobby-Fehler", error);
        if (error.error) {
            const lobbyStatusText = document.getElementById("lobby-status-text");
            if (lobbyStatusText) {
                lobbyStatusText.textContent = error.error;
            }
        }
        if (
            lobbyStatus &&
            lobbyStatus.can_start &&
            !lobbyStatus.started
        ) {
            multiplayerStartRequested = false;
        }
    });
}

function renderMultiplayerState(state) {
    const snakes = state.snakes || [];

    snakes.forEach((snakeData, playerIndex) => {
        const segments = snakeData.segments || [];

        segments.forEach((segment, segmentIndex) => {
            const elementId = `multiplayer-${playerIndex}-${segmentIndex}`;
            let elem = document.getElementById(elementId);

            if (!elem) {
                elem = document.createElementNS(
                    "http://www.w3.org/2000/svg",
                    "circle"
                );
                elem.setAttribute("id", elementId);
                svg.appendChild(elem);
            }

            elem.setAttribute("cx", segment.cx);
            elem.setAttribute("cy", segment.cy);
            elem.setAttribute("r", segment.r);
            elem.setAttribute("fill", segment.color);
            elem.style.filter = `drop-shadow(0 0 8px ${segment.color})`;
        });

        const existingSegments = Array.from(
            svg.querySelectorAll(`[id^="multiplayer-${playerIndex}-"]`)
        );
        existingSegments.forEach((elem) => {
            const segmentIndex = Number(elem.id.split("-").pop());
            if (segmentIndex >= segments.length) {
                elem.remove();
            }
        });

        if (segments.length > 0) {
            const head = segments[0];
            let nameLabel = document.getElementById(`multiplayer-name-${playerIndex}`);
            if (!nameLabel) {
                nameLabel = document.createElementNS(
                    "http://www.w3.org/2000/svg",
                    "text"
                );
                nameLabel.setAttribute("id", `multiplayer-name-${playerIndex}`);
                nameLabel.setAttribute("text-anchor", "middle");
                nameLabel.setAttribute("font-size", "18");
                nameLabel.setAttribute("font-weight", "700");
                nameLabel.setAttribute("fill", "#ffffff");
                nameLabel.setAttribute("stroke", "#1a1033");
                nameLabel.setAttribute("stroke-width", "3");
                nameLabel.setAttribute("paint-order", "stroke");
                svg.appendChild(nameLabel);
            }
            nameLabel.textContent = snakeData.name;
            nameLabel.setAttribute("x", head.cx);
            nameLabel.setAttribute("y", head.cy - head.r - 10);
        }
    });
}

profileColorInput.addEventListener("input", () => {
    playerColor = profileColorInput.value;
    profilePreview.style.background = playerColor;
    profilePreview.style.boxShadow = `0 0 16px ${playerColor}`;
});

profileContinue.addEventListener("click", () => {
    playerName = profileNameInput.value.trim();

    if (!playerName) {
        profileError.textContent = "Bitte gib deinen Namen ein.";
        profileNameInput.focus();
        return;
    }

    playerColor = profileColorInput.value;
    profileError.textContent = "";
    profileScreen.hidden = true;
    introScreen.hidden = false;

    if (multiplayerSocket) {
        joinedLobby = false;
        joinRequested = true;
        multiplayerStartRequested = false;
        multiplayerSocket.emit("lobby_join", {
            name: playerName,
            color: playerColor
        });
        if (!multiplayerSocket.connected) {
            multiplayerSocket.connect();
        }
        lobbyStatus = null;
        localReady = false;
        readyButton.textContent = "Verbinden...";
        readyButton.disabled = true;
        startButton.textContent = "Spiel starten";
        startButton.disabled = true;
    } else {
        const lobbyStatusText = document.getElementById("lobby-status-text");
        if (lobbyStatusText) {
            lobbyStatusText.textContent =
                "Keine Verbindung zum Multiplayer-Server.";
        }
        joinedLobby = true;
        lobbyStatus = null;
        localReady = false;
        updateLobbyControls();
    }
});

readyButton.addEventListener("click", () => {
    if (!multiplayerSocket || !multiplayerSocket.connected) {
        localReady = true;
        joinedLobby = true;
        readyButton.textContent = "Bereit";
        readyButton.disabled = true;
        startButton.disabled = false;
        startButton.textContent = "Einzelspiel starten";
        const lobbyStatusText = document.getElementById("lobby-status-text");
        if (lobbyStatusText) {
            lobbyStatusText.textContent =
                "Lokales Einzelspiel - Multiplayer ist nicht verbunden.";
        }
        return;
    }

    if (localReady) {
        return;
    }

    if (!joinedLobby) {
        joinRequested = true;
        pendingReady = true;
        multiplayerSocket.emit("lobby_join", { name: playerName, color: playerColor });
        readyButton.disabled = true;
        readyButton.textContent = "Verbinden...";
        return;
    }

    localReady = true;
    multiplayerSocket.emit("lobby_ready", { ready: true });
    updateLobbyControls();
});

startButton.addEventListener("click", () => {
    if (!multiplayerSocket || !multiplayerSocket.connected) {
        startLocalGame();
        return;
    }

    if (!lobbyStatus || !lobbyStatus.can_start) {
        return;
    }

    multiplayerSocket.emit("lobby_start");
});

async function startLocalGame() {
    startButton.disabled = true;
    try {
        const response = await fetch("/api/start-game", { method: "POST" });
        if (!response.ok) {
            throw new Error(`Start fehlgeschlagen (${response.status})`);
        }
        const data = await response.json();
        if (!data.started) {
            throw new Error("Das Spiel konnte nicht gestartet werden.");
        }
        gameStarted = true;
        scoreSubmitted = false;
        introScreen.hidden = true;
        quitButton.hidden = false;
    } catch (error) {
        console.error(error);
        startButton.disabled = false;
        const lobbyStatusText = document.getElementById("lobby-status-text");
        if (lobbyStatusText) {
            lobbyStatusText.textContent =
                "Das Spiel konnte nicht gestartet werden.";
        }
    }
}

closeButton.addEventListener("click", () => {
    window.close();
    if (!window.closed) {
        window.location.replace("https://github.com/Finni-200/Binni-space");
    }
});

quitButton.addEventListener("click", async () => {
    quitButton.disabled = true;
    try {
        const response = await fetch("/api/finish-game", { method: "POST" });
        showGameOver(await response.json());
    } catch (error) {
        console.error("Spiel konnte nicht beendet werden:", error);
        quitButton.disabled = false;
    }
});


// =====================================================
// SPIELFELD / FENSTERGRÖSSE
// =====================================================

async function updateViewport() {

    const width = window.innerWidth;
    const height = window.innerHeight;

    try {

        // Zuerst Backend über neue Größe informieren
        const response = await fetch("/update_field_size", {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                width: width,
                height: height
            })
        });

        const data = await response.json();

        fieldWidth = data.field_width;
        fieldHeight = data.field_height;

    } catch (error) {

        console.error("Fehler beim Update der Feldgröße:", error);

    }


    // SVG passend zum Fenster
    svg.setAttribute(
        "viewBox",
        `0 0 ${width} ${height}`
    );


    // Spielfeldgröße berechnen
const displayFieldWidth = fieldWidth;
const displayFieldHeight = fieldHeight;

const feld = document.getElementById("spielfeld");

feld.setAttribute("x", SPIELRAND);
feld.setAttribute("y", SPIELRAND);
feld.setAttribute("width", displayFieldWidth);
feld.setAttribute("height", displayFieldHeight);


    // Bewegungsdaten kommen jetzt über den Multiplayer-Socket.
}


// =====================================================
// SCHLANGE AKTUALISIEREN
// =====================================================

async function updateSnake() {

    try {

        const response = await fetch("/api/snake");
        const data = await response.json();

        const circles = data.snake || [];
        const foods = data.foods || [];
        const smallFoods = data.small_foods || [];
        const angryBirds = data.angry_birds || [];
        const currentLevel = data.current_level ?? 1;
        const score = data.score ?? 0;

        const levelText = document.getElementById("level-text");
        if (levelText) {
            levelText.textContent = `Level ${currentLevel}`;
        }

        const scoreText = document.getElementById("score-text");
        if (scoreText) {
            scoreText.textContent = `Punkte: ${score}`;
        }

        // ---------------------------------------------
        // Schlange
        // ---------------------------------------------

        circles.forEach((circle, index) => {
            let elem = document.getElementById(`circle-${index}`);

            if (!elem) {
                elem = document.createElementNS(
                    "http://www.w3.org/2000/svg",
                    "circle"
                );
                elem.setAttribute("id", `circle-${index}`);
                svg.appendChild(elem);
            }

            elem.setAttribute("cx", circle.cx);
            elem.setAttribute("cy", circle.cy);
            elem.setAttribute("r", circle.r);
            elem.setAttribute("fill", playerColor);
            elem.style.fill = playerColor;
            elem.style.filter = `drop-shadow(0 0 8px ${playerColor})`;
        });

        let nameLabel = document.getElementById("player-name-label");
        if (!nameLabel) {
            nameLabel = document.createElementNS(
                "http://www.w3.org/2000/svg",
                "text"
            );
            nameLabel.setAttribute("id", "player-name-label");
            nameLabel.setAttribute("text-anchor", "middle");
            nameLabel.setAttribute("font-size", "18");
            nameLabel.setAttribute("font-weight", "700");
            nameLabel.setAttribute("font-family", "Segoe UI, Arial, sans-serif");
            nameLabel.setAttribute("fill", "#ffffff");
            nameLabel.setAttribute("stroke", "#1a1033");
            nameLabel.setAttribute("stroke-width", "3");
            nameLabel.setAttribute("paint-order", "stroke");
            svg.appendChild(nameLabel);
        }

        if (circles.length > 0) {
            const head = circles[0];
            nameLabel.textContent = playerName;
            nameLabel.setAttribute("x", head.cx);
            nameLabel.setAttribute("y", head.cy - head.r - 10);
            nameLabel.style.display = playerName ? "block" : "none";
        } else {
            nameLabel.style.display = "none";
        }

        const existingCircles = Array.from(
            svg.querySelectorAll('[id^="circle-"]')
        );
        existingCircles.forEach((elem) => {
            const index = Number(elem.id.replace("circle-", ""));
            if (index >= circles.length) {
                elem.remove();
            }
        });


        // ---------------------------------------------
        // Normales Essen
        // ---------------------------------------------

        foods.forEach((food, index) => {

            let foodElem =
                document.getElementById(`food-${index}`);


            if (!foodElem) {

                foodElem = document.createElementNS(
                    "http://www.w3.org/2000/svg",
                    "circle"
                );

                foodElem.setAttribute(
                    "id",
                    `food-${index}`
                );

                svg.appendChild(foodElem);
            }


            foodElem.setAttribute("cx", food.cx);
            foodElem.setAttribute("cy", food.cy);
            foodElem.setAttribute("r", food.r);
            foodElem.setAttribute(
                "fill",
                "url(#foodGradient)"
            );
        });


        // ---------------------------------------------
        // Kleines Essen
        // ---------------------------------------------

        smallFoods.forEach((food, index) => {

            let foodElem =
                document.getElementById(
                    `small_food-${index}`
                );


            if (!foodElem) {

                foodElem = document.createElementNS(
                    "http://www.w3.org/2000/svg",
                    "circle"
                );

                foodElem.setAttribute(
                    "id",
                    `small_food-${index}`
                );

                svg.appendChild(foodElem);
            }


            foodElem.setAttribute("cx", food.cx);
            foodElem.setAttribute("cy", food.cy);
            foodElem.setAttribute("r", food.r);
            foodElem.setAttribute(
                "fill",
                "url(#small_foodGradient)"
            );
        });

        const existingSmallFoods =
            Array.from(
                svg.querySelectorAll('[id^="small_food-"]')
            );

        existingSmallFoods.forEach(foodElem => {

            const index =
                Number(
                    foodElem.id.replace("small_food-", "")
                );

            if (index >= smallFoods.length) {
                foodElem.remove();
            }
        });

        const existingAngryBirds = Array.from(
            svg.querySelectorAll('[id^="angry-bird-"]')
        );

        angryBirds.forEach((bird, index) => {
            let birdElem = document.getElementById(`angry-bird-${index}`);
            if (!birdElem) {
                birdElem = document.createElementNS(
                    "http://www.w3.org/2000/svg",
                    "path"
                );
                birdElem.setAttribute("id", `angry-bird-${index}`);
                svg.appendChild(birdElem);
            }

            birdElem.dataset.cx = bird.cx;
            birdElem.dataset.cy = bird.cy;
            birdElem.dataset.r = bird.r;
            birdElem.setAttribute("fill", bird.color);
            birdElem.setAttribute(
                "d",
                createMouthPath(bird.cx, bird.cy, bird.r, mouthPhase)
            );
        });

        existingAngryBirds.forEach(birdElem => {
            const index = Number(
                birdElem.id.replace("angry-bird-", "")
            );
            if (index >= angryBirds.length) {
                birdElem.remove();
            }
        });

        if (data.game_over && data.game_result && gameStarted && !scoreSubmitted) {
            showGameOver(data.game_result);
        }

    } catch (error) {

        console.error(
            "Fehler beim Aktualisieren der Schlange:",
            error
        );

    }
}

function showGameOver(result) {
    if (!result || result.saved === false) {
        return;
    }

    gameStarted = false;
    scoreSubmitted = true;
    quitButton.hidden = true;
    quitButton.disabled = false;
    introScore.textContent = `Dein Score ist ${result.score}`;

    const comparisonText = {
        besser: `Du warst besser als beim letzten Spiel (${result.previous_score} Punkte).`,
        schlechter: `Du warst schlechter als beim letzten Spiel (${result.previous_score} Punkte).`,
        gleich: `Du warst genauso gut wie beim letzten Spiel (${result.previous_score} Punkte).`,
        "erstes Spiel": "Das war dein erstes Spiel."
    };
    introComparison.textContent = comparisonText[result.comparison] || "";
    introComparison.hidden = !introComparison.textContent;
    startButton.textContent = "Nochmal spielen";
    closeButton.hidden = false;
    introScreen.hidden = false;
}

function createMouthPath(cx, cy, radius, phase) {
    const mouthAngle = 22 + (Math.sin(phase) + 1) * 24;
    const halfAngle = mouthAngle * Math.PI / 360;
    const upperX = cx + radius * Math.cos(halfAngle);
    const upperY = cy - radius * Math.sin(halfAngle);
    const lowerX = cx + radius * Math.cos(halfAngle);
    const lowerY = cy + radius * Math.sin(halfAngle);

    return `M ${cx} ${cy} L ${upperX} ${upperY} A ${radius} ${radius} 0 1 1 ${lowerX} ${lowerY} Z`;
}

function animateMouth(timestamp) {
    mouthPhase = timestamp / 260;
    document.querySelectorAll('[id^="angry-bird-"]').forEach(bird => {
        bird.setAttribute(
            "d",
            createMouthPath(
                Number(bird.dataset.cx),
                Number(bird.dataset.cy),
                Number(bird.dataset.r),
                mouthPhase
            )
        );
    });
    requestAnimationFrame(animateMouth);
}

window.addEventListener("load", () => {
    requestAnimationFrame(animateMouth);
});

let scoreSubmitted = false;
window.addEventListener("pagehide", () => {
    if (!gameStarted || scoreSubmitted) {
        return;
    }
    scoreSubmitted = true;
    fetch("/api/finish-game", {
        method: "POST",
        keepalive: true
    }).catch(error => {
        console.error("Score konnte nicht gespeichert werden:", error);
    });
});


// =====================================================
// TASTATUR
// =====================================================

document.addEventListener(
    "keydown",
    async function(event) {

        if (!gameStarted) {
            return;
        }

        let richtung = null;

        if (event.key === "ArrowUp") {
            richtung = "up";
        } else if (event.key === "ArrowDown") {
            richtung = "down";
        } else if (event.key === "ArrowLeft") {
            richtung = "left";
        } else if (event.key === "ArrowRight") {
            richtung = "right";
        }

        if (richtung) {
            event.preventDefault();
            if (multiplayerSocket && multiplayerSocket.connected) {
                multiplayerSocket.emit("game_direction", { direction: richtung });
            }
        }

    }
);


// =====================================================
// START
// =====================================================

// WICHTIG:
// Einmal beim Start ausführen.
// updateViewport wartet dabei auf das Backend
// und lädt anschließend sofort die richtige Schlange.
updateViewport();


// Bei Fenstergrößenänderung
window.addEventListener(
    "resize",
    updateViewport
);
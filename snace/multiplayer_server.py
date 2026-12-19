import os
from threading import Lock
from time import sleep
from random import randint
from uuid import uuid4
from flask import Flask, jsonify, request
from flask_socketio import SocketIO, emit
from flask_socketio import join_room, leave_room
from snace import Snace



app = Flask(__name__)
socketio = SocketIO(cors_allowed_origins="*")
MIN_PLAYERS = 2
MAX_PLAYERS = 3
MAX_NAME_LENGTH = 20
VALID_DIRECTIONS = {"up", "down", "left", "right"}

players = {}
player_ids_by_sid = {}
player_snakes = {}
game_started = False
game_loop_running = False
game_food = None
lobby_lock = Lock()

LOBBY_ROOM = "lobby"


def get_lobby_status():
    ready_count = sum(1 for player in players.values() if player["ready"])
    return {
        "players": list(players.values()),
        "player_count": len(players),
        "minimum_players": MIN_PLAYERS,
        "maximum_players": MAX_PLAYERS,
        "ready_players": ready_count,
        "can_start": (
            MIN_PLAYERS <= len(players) <= MAX_PLAYERS
            and ready_count == len(players)
            and not game_started
        ),
        "started": game_started,
    }


def broadcast_lobby_status():
    socketio.emit("lobby_status", get_lobby_status(), to=LOBBY_ROOM)


def initialize_player_snakes():
    player_snakes.clear()
    colors = ("#22c55e", "#3b82f6", "#f97316")

    for index, (player_id, player) in enumerate(players.items()):
        start_x = 350 + index * 300
        start_y = 300 + index * 150
        snake = Snace(
            x_1=start_x,
            y=start_y,
            farbe=colors[index % len(colors)],
            farbe_1=colors[index % len(colors)],
            durchmesser=50,
            anzahl=4,
            wartezeit=100,
            min_x=75,
            max_x=1725,
            min_y=75,
            max_y=875,
        )
        snake.set_direction("right")
        player["direction"] = "right"
        player["score"] = 0
        player_snakes[player_id] = snake

    spawn_game_food()


def spawn_game_food():
    global game_food

    occupied = set()
    for snake in player_snakes.values():
        occupied.update(
            (segment.x, segment.y)
            for segment in snake.segments
        )

    for _ in range(500):
        cx = 75 + randint(0, 33) * 50
        cy = 75 + randint(0, 16) * 50
        if (cx, cy) not in occupied:
            game_food = {
                "cx": cx,
                "cy": cy,
                "r": 25,
                "color": "#22c55e",
            }
            return

    game_food = None


def get_game_state():
    return {
        "food": game_food,
        "snakes": [
            {
                "player_id": player_id,
                "name": players[player_id]["name"],
                "direction": players[player_id]["direction"],
                "score": players[player_id].get("score", 0),
                "segments": snake.get_kreise(),
            }
            for player_id, snake in player_snakes.items()
            if player_id in players
        ]
    }


def run_game_loop():
    global game_loop_running, game_started, game_food

    while game_started:
        game_over = False
        winner = None

        with lobby_lock:
            for player_id, player in players.items():
                snake = player_snakes.get(player_id)
                if snake is None:
                    continue

                snake.set_direction(player["direction"])
                moved = snake.move(wrap=False)
                if not moved:
                    game_over = True
                    break

                head = snake.segments[0]
                if head.x <= 75 or head.x >= 1725 or head.y <= 75 or head.y >= 875:
                    game_over = True
                    break

                if any(
                    (head.x, head.y) == (segment.x, segment.y)
                    for segment in snake.segments[1:]
                ):
                    game_over = True
                    break

                for other_player_id, other_snake in player_snakes.items():
                    if other_player_id == player_id:
                        continue
                    if any(
                        (head.x, head.y) == (segment.x, segment.y)
                        for segment in other_snake.segments
                    ):
                        game_over = True
                        break
                if game_over:
                    break

                if game_food is not None:
                    if (head.x, head.y) == (game_food["cx"], game_food["cy"]):
                        tail = snake.segments[-1]
                        snake.segments.append(
                            type(tail)(tail.farbe, tail.durchmesser, tail.x, tail.y)
                        )
                        snake.length = len(snake.segments)
                        player["score"] = player.get("score", 0) + 1
                        spawn_game_food()

            if game_over:
                if players:
                    winner = max(
                        players.values(),
                        key=lambda player: player.get("score", 0),
                    )["name"]
                game_started = False
                socketio.emit("game_over", {
                    "winner": winner,
                    "snakes": get_game_state()["snakes"],
                }, to=LOBBY_ROOM)
            else:
                socketio.emit("game_state", get_game_state(), to=LOBBY_ROOM)

        sleep(0.1)

    game_loop_running = False


def start_game_loop():
    global game_loop_running
    if game_loop_running:
        return
    game_loop_running = True
    socketio.start_background_task(run_game_loop)


def start_lobby_locked():
    global game_started
    game_started = True
    initialize_player_snakes()
    start_game_loop()
    socketio.emit("lobby_started", {
        "started": True,
        "players": list(players.values()),
    }, to=LOBBY_ROOM)


# Kleiner erster WebSocket-Schritt: Verbindung bestätigen und trennen melden.
@socketio.on("connect")
def handle_connect():
    join_room(LOBBY_ROOM)
    emit("connected", {"message": "WebSocket-Verbindung erfolgreich."})
    with lobby_lock:
        emit("lobby_status", get_lobby_status())


@socketio.on("disconnect")
def handle_disconnect():
    leave_room(LOBBY_ROOM)
    sid = request.sid
    with lobby_lock:
        player_id = player_ids_by_sid.pop(sid, None)
        if player_id is not None:
            players.pop(player_id, None)
    broadcast_lobby_status()


@socketio.on("lobby_join")
def handle_lobby_join(data):
    if not isinstance(data, dict):
        emit("lobby_error", {"error": "Ein JSON-Objekt mit einem Namen wird benötigt."})
        return

    name = data.get("name")
    if not isinstance(name, str) or not name.strip():
        emit("lobby_error", {"error": "Bitte gib einen Namen ein."})
        return

    name = name.strip()
    if len(name) > MAX_NAME_LENGTH:
        emit("lobby_error", {
            "error": f"Der Name darf höchstens {MAX_NAME_LENGTH} Zeichen lang sein."
        })
        return

    with lobby_lock:
        if game_started:
            emit("lobby_error", {"error": "Das Spiel wurde bereits gestartet."})
            return
        if len(players) >= MAX_PLAYERS:
            emit("lobby_error", {"error": "Die Lobby ist voll."})
            return

        sid = request.sid
        if sid in player_ids_by_sid:
            emit("lobby_error", {"error": "Dieser WebSocket ist bereits in der Lobby."})
            return

        player = {
            "id": uuid4().hex,
            "name": name,
            "ready": False,
            "direction": None,
        }
        players[player["id"]] = player
        player_ids_by_sid[sid] = player["id"]
        emit("lobby_joined", {"player": player})

    broadcast_lobby_status()


@socketio.on("lobby_status_request")
def handle_lobby_status_request():
    with lobby_lock:
        emit("lobby_status", get_lobby_status())


@socketio.on("lobby_ready")
def handle_lobby_ready(data):
    if not isinstance(data, dict) or not isinstance(data.get("ready"), bool):
        emit("lobby_error", {
            "error": "Der Bereitschaftsstatus muss true oder false sein."
        })
        return

    with lobby_lock:
        sid = request.sid
        player_id = player_ids_by_sid.get(sid)
        if player_id is None:
            emit("lobby_error", {"error": "Du bist nicht in der Lobby."})
            return
        if game_started:
            emit("lobby_error", {"error": "Das Spiel wurde bereits gestartet."})
            return

        player = players[player_id]
        player["ready"] = data["ready"]
        emit("lobby_ready_updated", {"player": player})

    broadcast_lobby_status()


@socketio.on("lobby_leave")
def handle_lobby_leave():
    global game_started
    with lobby_lock:
        sid = request.sid
        player_id = player_ids_by_sid.pop(sid, None)
        if player_id is None:
            emit("lobby_error", {"error": "Du bist nicht in der Lobby."})
            return

        players.pop(player_id, None)
        if len(players) < MIN_PLAYERS:
            game_started = False

    broadcast_lobby_status()


@socketio.on("lobby_reset")
def handle_lobby_reset():
    global game_started, game_food
    with lobby_lock:
        players.clear()
        player_ids_by_sid.clear()
        player_snakes.clear()
        game_food = None
        game_started = False

    broadcast_lobby_status()


@socketio.on("lobby_start")
def handle_lobby_start():
    global game_started
    with lobby_lock:
        if len(players) < MIN_PLAYERS:
            emit("lobby_error", {
                "error": f"Mindestens {MIN_PLAYERS} Spieler werden benötigt."
            })
            return
        if len(players) > MAX_PLAYERS:
            emit("lobby_error", {"error": "Die Lobby ist voll."})
            return
        if game_started:
            emit("lobby_error", {"error": "Das Spiel wurde bereits gestartet."})
            return

        not_ready_players = [
            player["name"]
            for player in players.values()
            if not player["ready"]
        ]
        if not_ready_players:
            emit("lobby_error", {
                "error": "Alle Spieler müssen bereit sein:",
                "not_ready_players": not_ready_players,
            })
            return

        start_lobby_locked()

    broadcast_lobby_status()


@socketio.on("game_direction")
def handle_game_direction(data):
    if not isinstance(data, dict):
        emit("lobby_error", {"error": "Eine Richtungsnachricht wird benötigt."})
        return

    direction = data.get("direction")
    if direction not in VALID_DIRECTIONS:
        emit("lobby_error", {
            "error": "Richtung muss up, down, left oder right sein."
        })
        return

    with lobby_lock:
        if not game_started:
            emit("lobby_error", {"error": "Das Spiel wurde noch nicht gestartet."})
            return

        sid = request.sid
        player_id = player_ids_by_sid.get(sid)
        if player_id is None:
            emit("lobby_error", {"error": "Du bist nicht in der Lobby."})
            return

        player = players[player_id]
        current_direction = player["direction"]
        opposite_directions = {
            "up": "down",
            "down": "up",
            "left": "right",
            "right": "left",
        }
        if current_direction != opposite_directions[direction]:
            player["direction"] = direction

        emit("game_direction_updated", {
            "player_id": player_id,
            "direction": player["direction"],
        })


@app.get("/api/status")
def lobby_status():
    with lobby_lock:
        return jsonify(get_lobby_status())


@app.post("/api/join")
def join_lobby():
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify({"error": "Ein JSON-Objekt mit einem Namen wird benötigt."}), 400

    name = data.get("name")
    if not isinstance(name, str) or not name.strip():
        return jsonify({"error": "Bitte gib einen Namen ein."}), 400
    name = name.strip()
    if len(name) > MAX_NAME_LENGTH:
        return jsonify(
            {"error": f"Der Name darf höchstens {MAX_NAME_LENGTH} Zeichen lang sein."}
        ), 400

    with lobby_lock:
        if game_started:
            return jsonify({"error": "Das Spiel wurde bereits gestartet."}), 409
        if len(players) >= MAX_PLAYERS:
            return jsonify({"error": "Die Lobby ist voll."}), 409

        player = {"id": uuid4().hex, "name": name, "ready": False}
        players[player["id"]] = player
        return jsonify(
            {
                "player": player,
                "player_count": len(players),
                "can_start": len(players) >= MIN_PLAYERS and not game_started,
            }
        ), 201


@app.post("/api/leave")
def leave_lobby():
    data = request.get_json(silent=True)
    if not isinstance(data, dict) or not isinstance(data.get("player_id"), str):
        return jsonify({"error": "Eine Spieler-ID wird benötigt."}), 400

    global game_started
    with lobby_lock:
        if players.pop(data["player_id"], None) is None:
            return jsonify({"error": "Spieler nicht in der Lobby gefunden."}), 404
        if len(players) < MIN_PLAYERS:
            game_started = False
        return jsonify({"left": True, "player_count": len(players)})


@app.post("/api/ready")
def set_player_ready():
    data = request.get_json(silent=True)
    if not isinstance(data, dict) or not isinstance(data.get("player_id"), str):
        return jsonify({"error": "Eine Spieler-ID wird benötigt."}), 400

    ready = data.get("ready")
    if not isinstance(ready, bool):
        return jsonify({"error": "Der Bereitschaftsstatus muss true oder false sein."}), 400

    with lobby_lock:
        player = players.get(data["player_id"])
        if player is None:
            return jsonify({"error": "Spieler nicht in der Lobby gefunden."}), 404
        if game_started:
            return jsonify({"error": "Das Spiel wurde bereits gestartet."}), 409

        player["ready"] = ready
        ready_count = sum(1 for item in players.values() if item["ready"])
        return jsonify({
            "player": player,
            "ready_players": ready_count,
            "can_start": (
                MIN_PLAYERS <= len(players) <= MAX_PLAYERS
                and ready_count == len(players)
            ),
        })


@app.post("/api/reset")
def reset_lobby():
    global game_started, game_food
    with lobby_lock:
        players.clear()
        player_ids_by_sid.clear()
        player_snakes.clear()
        game_food = None
        game_started = False
        return jsonify({"reset": True, "player_count": 0})


@app.post("/api/start")
def start_game():
    global game_started
    with lobby_lock:
        if len(players) < MIN_PLAYERS:
            return jsonify(
                {"error": f"Mindestens {MIN_PLAYERS} Spieler werden benötigt."}
            ), 409
        if len(players) > MAX_PLAYERS:
            return jsonify({"error": "Die Lobby ist voll."}), 409
        if game_started:
            return jsonify({"error": "Das Spiel wurde bereits gestartet."}), 409
        not_ready_players = [
            player["name"]
            for player in players.values()
            if not player["ready"]
        ]
        if not_ready_players:
            return jsonify({
                "error": "Alle Spieler müssen bereit sein:",
                "not_ready_players": not_ready_players,
            }), 409
        game_started = True
        initialize_player_snakes()
        start_game_loop()
        return jsonify({"started": True, "players": list(players.values())})


if __name__ == "__main__":
    socketio.run(
        app,
        host="0.0.0.0",
        port=int(os.environ.get("PORT", "5003")),
        debug=False,
        allow_unsafe_werkzeug=True,
    )

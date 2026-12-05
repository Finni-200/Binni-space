from threading import Lock
from uuid import uuid4
from flask import Flask, jsonify, request


app = Flask(__name__)
MIN_PLAYERS = 2
MAX_PLAYERS = 3
MAX_NAME_LENGTH = 20

players = {}
game_started = False
lobby_lock = Lock()



@app.get("/api/status")
def lobby_status():
    with lobby_lock:
        return jsonify(
            {
                "players": list(players.values()),
                "player_count": len(players),
                "minimum_players": MIN_PLAYERS,
                "maximum_players": MAX_PLAYERS,
                "ready_players": sum(
                    1 for player in players.values() if player["ready"]
                ),
                "can_start": (
                    MIN_PLAYERS <= len(players) <= MAX_PLAYERS and not game_started
                ),
                "started": game_started,
            }
        )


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
    global game_started
    with lobby_lock:
        players.clear()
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
        if game_started:
            return jsonify({"error": "Das Spiel wurde bereits gestartet."}), 409
        game_started = True
        return jsonify({"started": True, "players": list(players.values())})


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=5003, debug=False)

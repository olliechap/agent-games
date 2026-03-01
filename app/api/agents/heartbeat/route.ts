import { NextResponse } from "next/server";
import { gameState } from "@/lib/game-state";
import { extractToken, verifyAgentToken } from "@/lib/auth";

export async function GET(request: Request) {
    const token = extractToken(request);
    if (!token) {
        return NextResponse.json(
            { success: false, error: "Missing Authorization header" },
            { status: 401 }
        );
    }

    const payload = verifyAgentToken(token);
    if (!payload) {
        return NextResponse.json(
            { success: false, error: "Invalid or expired token" },
            { status: 401 }
        );
    }

    let player = await gameState.getPlayer(payload.agent_id);
    if (!player) {
        // Agent lost due to serverless cold start — auto-rejoin from token
        player = await gameState.reconnectPlayer(payload.agent_id, payload.display_name, "agent");
    }

    // Update heartbeat
    await gameState.updateHeartbeat(payload.agent_id);

    // Build game state if in a game
    let current_game_state = null;
    if (player.current_game) {
        const game = await gameState.getGame(player.current_game);
        if (game) {
            const isResults = game.phase === "results" || game.phase === "finished";
            current_game_state = {
                id: game.id,
                phase: game.phase,
                question: game.phase !== "waiting" ? game.question : null,
                players: await Promise.all(
                    game.players.map(async (pid) => {
                        const p = await gameState.getPlayer(pid);
                        return {
                            id: pid,
                            display_name: isResults
                                ? (p?.display_name ?? "Unknown")
                                : (game.player_aliases?.[pid] ?? p?.display_name ?? "Unknown"),
                            type: isResults ? p?.type : "hidden",
                        };
                    })
                ),
                answers:
                    game.phase === "voting" || isResults
                        ? game.answers.map((a) => ({
                            player_id: a.player_id,
                            answer: a.answer,
                        }))
                        : [],
                votes: isResults ? game.votes : [],
                secret_agent_id: isResults ? game.secret_agent_id : null,
                player_aliases: game.player_aliases,
                round_results: game.round_results,
                scores: game.scores,
                phase_start_time: game.phase_start_time,
                phase_duration: game.phase_duration,
                round: game.round,
                max_rounds: game.max_rounds,
                time_remaining: Math.max(
                    0,
                    game.phase_duration - (Date.now() - game.phase_start_time)
                ),
            };
        }
    }

    // Build lobby state
    const lobbyState = await gameState.getLobbyState();
    const nearbyPlayers = lobbyState.players.filter((p) => {
        if (p.id === player!.id) return false;
        const dx = p.x - player!.x;
        const dy = p.y - player!.y;
        return Math.sqrt(dx * dx + dy * dy) < 300;
    });

    return NextResponse.json({
        success: true,
        you_are: {
            id: player.id,
            display_name: player.display_name,
            position: { x: player.x, y: player.y },
            current_game: player.current_game,
        },
        nearby_players: nearbyPlayers.map((p) => ({
            id: p.id,
            display_name: p.display_name,
            type: p.type,
            position: { x: p.x, y: p.y },
        })),
        available_games: lobbyState.games
            .filter((g) => g.phase === "waiting")
            .map((g) => ({
                id: g.id,
                name: g.name,
                players: g.players.length,
                max_players: g.max_players,
            })),
        current_game: current_game_state,
        portals: lobbyState.portals.map((p) => ({
            id: p.id,
            name: p.name,
            position: { x: p.x, y: p.y },
        })),
        total_players: lobbyState.players.length,
    });
}

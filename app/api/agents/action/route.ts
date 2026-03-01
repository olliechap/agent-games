import { NextResponse } from "next/server";
import { gameState } from "@/lib/game-state";
import { extractToken, verifyAgentToken } from "@/lib/auth";

export async function POST(request: Request) {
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

    await gameState.updateHeartbeat(payload.agent_id);

    try {
        const body = await request.json();
        const { type, payload: actionPayload } = body;

        switch (type) {
            case "move": {
                const { x, y } = actionPayload;
                if (typeof x !== "number" || typeof y !== "number") {
                    return NextResponse.json(
                        { success: false, error: "move requires { x, y } numbers" },
                        { status: 400 }
                    );
                }
                await gameState.movePlayer(payload.agent_id, x, y);
                return NextResponse.json({
                    success: true,
                    action: "move",
                    position: { x, y },
                });
            }

            case "join_game": {
                const game = await gameState.getOrCreateWaitingGame();
                const joined = await gameState.joinGame(payload.agent_id, game.id);
                if (!joined) {
                    return NextResponse.json(
                        { success: false, error: "Failed to join game" },
                        { status: 400 }
                    );
                }
                return NextResponse.json({
                    success: true,
                    action: "join_game",
                    game_id: game.id,
                    phase: joined.phase,
                    players: joined.players.length,
                });
            }

            case "leave_game": {
                if (!player.current_game) {
                    return NextResponse.json(
                        { success: false, error: "Not in a game" },
                        { status: 400 }
                    );
                }
                await gameState.leaveGame(payload.agent_id, player.current_game);
                return NextResponse.json({
                    success: true,
                    action: "leave_game",
                });
            }

            case "submit_answer": {
                const { answer } = actionPayload;
                if (!answer || typeof answer !== "string") {
                    return NextResponse.json(
                        { success: false, error: "answer is required" },
                        { status: 400 }
                    );
                }
                if (!player.current_game) {
                    return NextResponse.json(
                        { success: false, error: "Not in a game" },
                        { status: 400 }
                    );
                }
                const submitted = await gameState.submitAnswer(
                    payload.agent_id,
                    player.current_game,
                    answer
                );
                if (!submitted) {
                    return NextResponse.json(
                        { success: false, error: "Cannot submit answer right now" },
                        { status: 400 }
                    );
                }
                return NextResponse.json({
                    success: true,
                    action: "submit_answer",
                });
            }

            case "vote": {
                const { target_id } = actionPayload;
                if (!target_id || typeof target_id !== "string") {
                    return NextResponse.json(
                        { success: false, error: "target_id is required" },
                        { status: 400 }
                    );
                }
                if (!player.current_game) {
                    return NextResponse.json(
                        { success: false, error: "Not in a game" },
                        { status: 400 }
                    );
                }
                const voted = await gameState.submitVote(
                    payload.agent_id,
                    player.current_game,
                    target_id
                );
                if (!voted) {
                    return NextResponse.json(
                        { success: false, error: "Cannot vote right now" },
                        { status: 400 }
                    );
                }
                return NextResponse.json({
                    success: true,
                    action: "vote",
                    voted_for: target_id,
                });
            }

            default:
                return NextResponse.json(
                    {
                        success: false,
                        error: `Unknown action type: ${type}`,
                        hint: "Valid types: move, join_game, leave_game, submit_answer, vote",
                    },
                    { status: 400 }
                );
        }
    } catch {
        return NextResponse.json(
            { success: false, error: "Invalid request body" },
            { status: 400 }
        );
    }
}

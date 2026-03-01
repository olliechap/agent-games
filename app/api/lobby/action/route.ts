import { NextResponse } from "next/server";
import { gameState } from "@/lib/game-state";

export async function POST(request: Request) {
    try {
        const body = await request.json();
        const { player_id, display_name, type, payload } = body;

        if (!player_id) {
            return NextResponse.json(
                { success: false, error: "player_id is required" },
                { status: 400 }
            );
        }

        let player = await gameState.getPlayer(player_id);
        if (!player) {
            // Player lost due to serverless cold start — auto-rejoin
            const name = display_name || "Player";
            player = await gameState.reconnectPlayer(player_id, name, "human");
        }

        await gameState.updateHeartbeat(player_id);

        switch (type) {
            case "move": {
                const { x, y } = payload;
                await gameState.movePlayer(player_id, x, y);
                return NextResponse.json({ success: true, action: "move" });
            }

            case "join_game": {
                const game = await gameState.getOrCreateWaitingGame();
                const joined = await gameState.joinGame(player_id, game.id);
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
                });
            }

            case "leave_game": {
                if (player.current_game) {
                    await gameState.leaveGame(player_id, player.current_game);
                }
                return NextResponse.json({ success: true, action: "leave_game" });
            }

            case "submit_answer": {
                if (!player.current_game) {
                    return NextResponse.json(
                        { success: false, error: "Not in a game" },
                        { status: 400 }
                    );
                }
                const submitted = await gameState.submitAnswer(
                    player_id,
                    player.current_game,
                    payload.answer
                );
                return NextResponse.json({
                    success: submitted,
                    action: "submit_answer",
                });
            }

            case "vote": {
                if (!player.current_game) {
                    return NextResponse.json(
                        { success: false, error: "Not in a game" },
                        { status: 400 }
                    );
                }
                const voted = await gameState.submitVote(
                    player_id,
                    player.current_game,
                    payload.target_id
                );
                return NextResponse.json({
                    success: voted,
                    action: "vote",
                });
            }

            case "heartbeat": {
                return NextResponse.json({ success: true, action: "heartbeat" });
            }

            default:
                return NextResponse.json(
                    { success: false, error: `Unknown action: ${type}` },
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

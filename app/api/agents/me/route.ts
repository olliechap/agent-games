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

    return NextResponse.json({
        success: true,
        agent: {
            id: player.id,
            display_name: player.display_name,
            type: player.type,
            position: { x: player.x, y: player.y },
            connected: player.connected,
            current_game: player.current_game,
        },
    });
}

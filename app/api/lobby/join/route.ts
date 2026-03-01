import { NextResponse } from "next/server";
import { v4 as uuidv4 } from "uuid";
import { gameState } from "@/lib/game-state";

export async function POST(request: Request) {
    try {
        const body = await request.json();
        const { display_name, player_id: existingId } = body;

        if (!display_name || typeof display_name !== "string") {
            return NextResponse.json(
                { success: false, error: "display_name is required" },
                { status: 400 }
            );
        }

        const player_id = existingId || uuidv4();

        // Check if player already exists (reconnecting)
        let player = await gameState.getPlayer(player_id);
        if (player) {
            // Reconnecting — use reconnectPlayer to refresh state
            player = await gameState.reconnectPlayer(player_id, display_name, "human");
        } else {
            // New player
            player = await gameState.addPlayer(player_id, display_name, "human");
        }

        return NextResponse.json({
            success: true,
            player_id: player.id,
            display_name: player.display_name,
            position: { x: player.x, y: player.y },
            current_game: player.current_game,
        });
    } catch (err) {
        console.error("Lobby join error:", err);
        return NextResponse.json(
            { success: false, error: "Invalid request body", detail: String(err) },
            { status: 400 }
        );
    }
}

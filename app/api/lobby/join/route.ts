import { NextResponse } from "next/server";
import { v4 as uuidv4 } from "uuid";
import { gameState } from "@/lib/game-state";

export async function POST(request: Request) {
    try {
        const body = await request.json();
        const { display_name } = body;

        if (!display_name || typeof display_name !== "string") {
            return NextResponse.json(
                { success: false, error: "display_name is required" },
                { status: 400 }
            );
        }

        const player_id = uuidv4();
        const player = gameState.addPlayer(player_id, display_name, "human");

        return NextResponse.json({
            success: true,
            player_id,
            display_name,
            position: { x: player.x, y: player.y },
        });
    } catch {
        return NextResponse.json(
            { success: false, error: "Invalid request body" },
            { status: 400 }
        );
    }
}

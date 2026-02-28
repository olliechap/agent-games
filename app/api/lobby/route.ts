import { NextResponse } from "next/server";
import { gameState } from "@/lib/game-state";

export async function GET() {
    const lobby = gameState.getLobbyState();
    return NextResponse.json({
        success: true,
        ...lobby,
    });
}

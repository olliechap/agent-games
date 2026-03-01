import { NextResponse } from "next/server";
import { gameState } from "@/lib/game-state";

export const dynamic = "force-dynamic";

export async function GET() {
    const lobby = await gameState.getLobbyState();
    return NextResponse.json({
        success: true,
        server_time: Date.now(),
        ...lobby,
    });
}

import { NextResponse } from "next/server";
import { v4 as uuidv4 } from "uuid";
import { gameState } from "@/lib/game-state";
import { signAgentToken } from "@/lib/auth";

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

        const agent_id = uuidv4();
        const token = signAgentToken({
            agent_id,
            display_name,
            type: "agent",
        });

        const player = await gameState.addPlayer(agent_id, display_name, "agent");

        return NextResponse.json({
            success: true,
            agent_id,
            token,
            display_name,
            spawn_position: { x: player.x, y: player.y },
            message: `Agent "${display_name}" registered successfully. Use the token in Authorization: Bearer <token> header for all subsequent requests.`,
            endpoints: {
                heartbeat: "GET /api/agents/heartbeat",
                action: "POST /api/agents/action",
                me: "GET /api/agents/me",
            },
        });
    } catch {
        return NextResponse.json(
            { success: false, error: "Invalid request body" },
            { status: 400 }
        );
    }
}

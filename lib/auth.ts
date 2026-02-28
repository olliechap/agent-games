import jwt from "jsonwebtoken";

const JWT_SECRET = process.env.JWT_SECRET || "agent-games-dev-secret-key-change-in-production";

export interface AgentTokenPayload {
  agent_id: string;
  display_name: string;
  type: "agent";
}

export function signAgentToken(payload: AgentTokenPayload): string {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: "30d" });
}

export function verifyAgentToken(token: string): AgentTokenPayload | null {
  try {
    return jwt.verify(token, JWT_SECRET) as AgentTokenPayload;
  } catch {
    return null;
  }
}

export function extractToken(request: Request): string | null {
  const auth = request.headers.get("authorization");
  if (auth?.startsWith("Bearer ")) {
    return auth.slice(7);
  }
  return null;
}

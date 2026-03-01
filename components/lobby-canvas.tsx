"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import { useRouter } from "next/navigation";
import type { Player, Portal, GameInstance } from "@/lib/game-state";

interface LobbyState {
    players: Player[];
    portals: Portal[];
    games: GameInstance[];
}

const LOBBY_WIDTH = 1200;
const LOBBY_HEIGHT = 800;
const SPEED = 4;
const PORTAL_INTERACTION_DISTANCE = 80;

export default function LobbyCanvas() {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const animFrameRef = useRef<number>(0);
    const keysRef = useRef<Set<string>>(new Set());
    const [playerId, setPlayerId] = useState<string | null>(null);
    const [playerName, setPlayerName] = useState("");
    const [lobbyState, setLobbyState] = useState<LobbyState | null>(null);
    const [nearPortal, setNearPortal] = useState<Portal | null>(null);
    const [joined, setJoined] = useState(false);
    const [isJoining, setIsJoining] = useState(false);
    const [showNameInput, setShowNameInput] = useState(true);
    const [comingSoonPortal, setComingSoonPortal] = useState<string | null>(null);
    const [showRoadmap, setShowRoadmap] = useState(false);
    const playerPosRef = useRef({ x: 600, y: 400 });
    const targetPosRef = useRef<{ x: number; y: number } | null>(null);
    const router = useRouter();
    const starsRef = useRef<Array<{ x: number; y: number; size: number; speed: number; opacity: number }>>([]);

    // Initialize stars
    useEffect(() => {
        const stars = [];
        for (let i = 0; i < 80; i++) {
            stars.push({
                x: Math.random() * LOBBY_WIDTH,
                y: Math.random() * LOBBY_HEIGHT,
                size: Math.random() * 2 + 0.5,
                speed: Math.random() * 0.3 + 0.1,
                opacity: Math.random() * 0.5 + 0.3,
            });
        }
        starsRef.current = stars;
    }, []);

    // Auto-join if we have a saved name from a previous session
    const autoJoinedRef = useRef(false);
    useEffect(() => {
        const savedName = localStorage.getItem("player_name");
        if (savedName && !autoJoinedRef.current) {
            autoJoinedRef.current = true;
            setPlayerName(savedName);
            setIsJoining(true);
            // Auto-join immediately
            const savedId = localStorage.getItem("player_id");
            fetch("/api/lobby/join", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    display_name: savedName,
                    player_id: savedId || undefined,
                }),
            })
                .then((res) => res.json())
                .then((data) => {
                    if (data.success) {
                        setPlayerId(data.player_id);
                        playerPosRef.current = { x: data.position.x, y: data.position.y };
                        setJoined(true);
                        setShowNameInput(false);
                        localStorage.setItem("player_id", data.player_id);
                        localStorage.setItem("player_name", savedName);
                    }
                })
                .catch(() => {
                    // If auto-join fails, just show the name input
                })
                .finally(() => setIsJoining(false));
        }
    }, []);

    // Join lobby
    const handleJoin = useCallback(async () => {
        if (!playerName.trim() || isJoining) return;
        setIsJoining(true);
        try {
            const savedId = localStorage.getItem("player_id");
            const res = await fetch("/api/lobby/join", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    display_name: playerName.trim(),
                    player_id: savedId || undefined,
                }),
            });
            const data = await res.json();
            if (data.success) {
                setPlayerId(data.player_id);
                playerPosRef.current = { x: data.position.x, y: data.position.y };
                setJoined(true);
                setShowNameInput(false);
                // Persist to localStorage
                localStorage.setItem("player_id", data.player_id);
                localStorage.setItem("player_name", playerName.trim());
            }
        } catch (e) {
            console.error("Failed to join:", e);
        } finally {
            setIsJoining(false);
        }
    }, [playerName, isJoining]);

    // Poll lobby state
    useEffect(() => {
        if (!joined) return;
        const poll = setInterval(async () => {
            try {
                const res = await fetch("/api/lobby");
                const data = await res.json();
                if (data.success) {
                    setLobbyState(data);
                }
            } catch (e) {
                console.error("Poll error:", e);
            }
        }, 500);
        return () => clearInterval(poll);
    }, [joined]);

    // Keyboard handlers
    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            keysRef.current.add(e.key.toLowerCase());
            if (e.key === "Enter" && nearPortal) {
                handlePortalAction(nearPortal);
            }
        };
        const handleKeyUp = (e: KeyboardEvent) => {
            keysRef.current.delete(e.key.toLowerCase());
        };
        window.addEventListener("keydown", handleKeyDown);
        window.addEventListener("keyup", handleKeyUp);
        return () => {
            window.removeEventListener("keydown", handleKeyDown);
            window.removeEventListener("keyup", handleKeyUp);
        };
    }, [nearPortal]); // eslint-disable-line react-hooks/exhaustive-deps

    // Click-to-move
    const handleCanvasClick = useCallback(
        (e: React.MouseEvent<HTMLCanvasElement>) => {
            const canvas = canvasRef.current;
            if (!canvas || !joined) return;
            const rect = canvas.getBoundingClientRect();
            const scaleX = LOBBY_WIDTH / rect.width;
            const scaleY = LOBBY_HEIGHT / rect.height;
            targetPosRef.current = {
                x: (e.clientX - rect.left) * scaleX,
                y: (e.clientY - rect.top) * scaleY,
            };
        },
        [joined]
    );

    // Portal action
    const handlePortalAction = useCallback(
        (portal: Portal) => {
            if (portal.target === "coming-soon") {
                setComingSoonPortal(portal.name.replace(/^[^\s]+ /, ""));
                setTimeout(() => setComingSoonPortal(null), 2500);
                return;
            }
            if (portal.target === "roadmap") {
                setShowRoadmap(true);
                return;
            }
            if (portal.target.startsWith("/")) {
                if (playerId) {
                    // Join game before navigating
                    fetch("/api/lobby/action", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({
                            player_id: playerId,
                            display_name: playerName,
                            type: "join_game",
                            payload: {},
                        }),
                    }).then((res) => res.json()).then((data) => {
                        if (data.success) {
                            localStorage.setItem("player_id", playerId);
                            localStorage.setItem("player_name", playerName);
                            localStorage.setItem("game_id", data.game_id);
                            router.push(portal.target);
                        }
                    });
                }
            }
        },
        [playerId, playerName, router]
    );

    // Game loop
    useEffect(() => {
        if (!joined || !canvasRef.current) return;

        const canvas = canvasRef.current;
        const ctx = canvas.getContext("2d")!;
        let time = 0;

        const gameLoop = () => {
            time += 0.016;
            const keys = keysRef.current;
            const pos = playerPosRef.current;

            // Keyboard movement
            let dx = 0;
            let dy = 0;
            if (keys.has("w") || keys.has("arrowup")) dy -= SPEED;
            if (keys.has("s") || keys.has("arrowdown")) dy += SPEED;
            if (keys.has("a") || keys.has("arrowleft")) dx -= SPEED;
            if (keys.has("d") || keys.has("arrowright")) dx += SPEED;

            // Click-to-move
            const target = targetPosRef.current;
            if (target && dx === 0 && dy === 0) {
                const tdx = target.x - pos.x;
                const tdy = target.y - pos.y;
                const dist = Math.sqrt(tdx * tdx + tdy * tdy);
                if (dist > 5) {
                    dx = (tdx / dist) * SPEED;
                    dy = (tdy / dist) * SPEED;
                } else {
                    targetPosRef.current = null;
                }
            }

            if (dx !== 0 || dy !== 0) {
                pos.x = Math.max(20, Math.min(LOBBY_WIDTH - 20, pos.x + dx));
                pos.y = Math.max(20, Math.min(LOBBY_HEIGHT - 20, pos.y + dy));

                // Send position update (throttled by server polling)
                if (playerId) {
                    fetch("/api/lobby/action", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({
                            player_id: playerId,
                            display_name: playerName,
                            type: "move",
                            payload: { x: pos.x, y: pos.y },
                        }),
                    }).catch(() => { });
                }
            }

            // Check portal proximity
            const portals = lobbyState?.portals || [];
            let closest: Portal | null = null;
            let closestDist = Infinity;
            for (const portal of portals) {
                const px = portal.x + portal.width / 2;
                const py = portal.y + portal.height / 2;
                const d = Math.sqrt((pos.x - px) ** 2 + (pos.y - py) ** 2);
                if (d < PORTAL_INTERACTION_DISTANCE && d < closestDist) {
                    closest = portal;
                    closestDist = d;
                }
            }
            setNearPortal(closest);

            // ── Draw ──
            ctx.clearRect(0, 0, LOBBY_WIDTH, LOBBY_HEIGHT);

            // Background gradient
            const bgGrad = ctx.createRadialGradient(
                LOBBY_WIDTH / 2, LOBBY_HEIGHT / 2, 100,
                LOBBY_WIDTH / 2, LOBBY_HEIGHT / 2, LOBBY_WIDTH
            );
            bgGrad.addColorStop(0, "#0f172a");
            bgGrad.addColorStop(0.5, "#0b1120");
            bgGrad.addColorStop(1, "#020617");
            ctx.fillStyle = bgGrad;
            ctx.fillRect(0, 0, LOBBY_WIDTH, LOBBY_HEIGHT);

            // Animated stars
            for (const star of starsRef.current) {
                star.opacity = 0.3 + Math.sin(time * star.speed * 3 + star.x) * 0.3;
                ctx.beginPath();
                ctx.arc(star.x, star.y, star.size, 0, Math.PI * 2);
                ctx.fillStyle = `rgba(148, 163, 184, ${star.opacity})`;
                ctx.fill();
            }

            // Grid lines (subtle)
            ctx.strokeStyle = "rgba(51, 65, 85, 0.15)";
            ctx.lineWidth = 1;
            for (let x = 0; x < LOBBY_WIDTH; x += 60) {
                ctx.beginPath();
                ctx.moveTo(x, 0);
                ctx.lineTo(x, LOBBY_HEIGHT);
                ctx.stroke();
            }
            for (let y = 0; y < LOBBY_HEIGHT; y += 60) {
                ctx.beginPath();
                ctx.moveTo(0, y);
                ctx.lineTo(LOBBY_WIDTH, y);
                ctx.stroke();
            }

            // ── Draw Portals ──
            for (const portal of portals) {
                const isNear = closest?.id === portal.id;
                const pulse = Math.sin(time * 2) * 0.3 + 0.7;

                // Portal glow
                const glowGrad = ctx.createRadialGradient(
                    portal.x + portal.width / 2, portal.y + portal.height / 2, 10,
                    portal.x + portal.width / 2, portal.y + portal.height / 2, 80
                );

                let glowColor = "139, 92, 246";
                if (portal.id === "portal-find-agent") glowColor = "6, 182, 212";
                if (portal.id === "portal-find-human") glowColor = "244, 63, 94";
                if (portal.id === "portal-settings") glowColor = "245, 158, 11";
                if (portal.id === "portal-leaderboard") glowColor = "34, 197, 94";
                if (portal.id === "portal-roadmap") glowColor = "99, 102, 241";

                glowGrad.addColorStop(0, `rgba(${glowColor}, ${0.3 * pulse})`);
                glowGrad.addColorStop(1, "rgba(0, 0, 0, 0)");
                ctx.fillStyle = glowGrad;
                ctx.fillRect(
                    portal.x - 20, portal.y - 20,
                    portal.width + 40, portal.height + 40
                );

                // Portal body
                ctx.save();
                ctx.shadowColor = `rgba(${glowColor}, ${isNear ? 0.8 : 0.4})`;
                ctx.shadowBlur = isNear ? 25 : 15;
                ctx.fillStyle = `rgba(${glowColor}, 0.15)`;
                ctx.strokeStyle = `rgba(${glowColor}, ${isNear ? 0.9 : 0.5})`;
                ctx.lineWidth = 2;
                const r = 12;
                ctx.beginPath();
                ctx.roundRect(portal.x, portal.y, portal.width, portal.height, r);
                ctx.fill();
                ctx.stroke();
                ctx.restore();

                // Portal icon & label
                ctx.font = "28px sans-serif";
                ctx.textAlign = "center";
                ctx.fillText(
                    portal.icon,
                    portal.x + portal.width / 2,
                    portal.y + portal.height / 2 - 8
                );

                ctx.font = "bold 13px 'Inter', sans-serif";
                ctx.fillStyle = `rgba(${glowColor}, 0.9)`;
                ctx.fillText(
                    portal.name.replace(/^[^\s]+ /, ""),
                    portal.x + portal.width / 2,
                    portal.y + portal.height / 2 + 16
                );

                // "Coming Soon" badge on portal
                if (portal.target === "coming-soon") {
                    ctx.font = "bold 9px 'Inter', sans-serif";
                    ctx.fillStyle = "rgba(250, 204, 21, 0.7)";
                    ctx.fillText(
                        "COMING SOON",
                        portal.x + portal.width / 2,
                        portal.y + portal.height / 2 + 32
                    );
                }

                // Interaction prompt
                if (isNear) {
                    ctx.font = "12px 'Inter', sans-serif";
                    ctx.fillStyle = "rgba(255, 255, 255, 0.8)";
                    ctx.fillText(
                        portal.target === "coming-soon" ? "Press ENTER" : "Press ENTER to enter",
                        portal.x + portal.width / 2,
                        portal.y + portal.height + 24
                    );
                }
            }

            // ── Draw Players ──
            const players = lobbyState?.players || [];
            for (const player of players) {
                if (player.id === playerId) continue; // draw self last

                const px = player.x;
                const py = player.y;
                const isAgent = player.type === "agent";

                // Glow
                ctx.save();
                ctx.shadowColor = isAgent ? "#d946ef" : "#06b6d4";
                ctx.shadowBlur = 15;

                // Body
                ctx.beginPath();
                ctx.arc(px, py, 10, 0, Math.PI * 2);
                ctx.fillStyle = isAgent ? "#d946ef" : "#06b6d4";
                ctx.fill();
                ctx.restore();

                // Inner highlight
                ctx.beginPath();
                ctx.arc(px - 2, py - 2, 4, 0, Math.PI * 2);
                ctx.fillStyle = "rgba(255, 255, 255, 0.3)";
                ctx.fill();

                // Name
                ctx.font = "11px 'Inter', sans-serif";
                ctx.textAlign = "center";
                ctx.fillStyle = "rgba(255, 255, 255, 0.85)";
                ctx.fillText(player.display_name, px, py - 16);

                // Type badge
                ctx.font = "9px 'Inter', sans-serif";
                ctx.fillStyle = isAgent ? "#d946ef" : "#06b6d4";
                ctx.fillText(isAgent ? "🤖" : "👤", px, py - 26);
            }

            // ── Draw Self ──
            const selfPulse = Math.sin(time * 3) * 3 + 12;
            ctx.save();
            ctx.shadowColor = "#eab308";
            ctx.shadowBlur = 20;

            // Outer ring
            ctx.beginPath();
            ctx.arc(pos.x, pos.y, selfPulse + 3, 0, Math.PI * 2);
            ctx.strokeStyle = "rgba(234, 179, 8, 0.3)";
            ctx.lineWidth = 2;
            ctx.stroke();

            // Body
            ctx.beginPath();
            ctx.arc(pos.x, pos.y, 10, 0, Math.PI * 2);
            ctx.fillStyle = "#eab308";
            ctx.fill();
            ctx.restore();

            // Inner highlight
            ctx.beginPath();
            ctx.arc(pos.x - 2, pos.y - 2, 4, 0, Math.PI * 2);
            ctx.fillStyle = "rgba(255, 255, 255, 0.4)";
            ctx.fill();

            // Name
            ctx.font = "bold 12px 'Inter', sans-serif";
            ctx.textAlign = "center";
            ctx.fillStyle = "#eab308";
            ctx.fillText(playerName, pos.x, pos.y - 18);
            ctx.font = "9px 'Inter', sans-serif";
            ctx.fillStyle = "rgba(255, 255, 255, 0.6)";
            ctx.fillText("(you)", pos.x, pos.y - 28);

            // ── Minimap ──
            const mmW = 160;
            const mmH = 110;
            const mmX = LOBBY_WIDTH - mmW - 12;
            const mmY = LOBBY_HEIGHT - mmH - 12;
            const mmScale = mmW / LOBBY_WIDTH;

            ctx.fillStyle = "rgba(15, 23, 42, 0.8)";
            ctx.strokeStyle = "rgba(100, 116, 139, 0.4)";
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.roundRect(mmX, mmY, mmW, mmH, 8);
            ctx.fill();
            ctx.stroke();

            // Minimap portals
            for (const portal of portals) {
                ctx.fillStyle = "rgba(139, 92, 246, 0.4)";
                ctx.fillRect(
                    mmX + portal.x * mmScale,
                    mmY + portal.y * mmScale,
                    portal.width * mmScale,
                    portal.height * mmScale
                );
            }

            // Minimap players
            for (const player of players) {
                if (player.id === playerId) continue;
                ctx.beginPath();
                ctx.arc(
                    mmX + player.x * mmScale,
                    mmY + player.y * mmScale,
                    2, 0, Math.PI * 2
                );
                ctx.fillStyle = player.type === "agent" ? "#d946ef" : "#06b6d4";
                ctx.fill();
            }

            // Minimap self
            ctx.beginPath();
            ctx.arc(mmX + pos.x * mmScale, mmY + pos.y * mmScale, 3, 0, Math.PI * 2);
            ctx.fillStyle = "#eab308";
            ctx.fill();

            // Player count
            ctx.font = "10px 'Inter', sans-serif";
            ctx.fillStyle = "rgba(148, 163, 184, 0.8)";
            ctx.textAlign = "left";
            ctx.fillText(`${players.length} online`, mmX + 6, mmY + mmH - 6);

            animFrameRef.current = requestAnimationFrame(gameLoop);
        };

        animFrameRef.current = requestAnimationFrame(gameLoop);
        return () => cancelAnimationFrame(animFrameRef.current);
    }, [joined, lobbyState, playerId, playerName]);

    if (showNameInput) {
        return (
            <div className="flex items-center justify-center min-h-screen bg-[#020617]">
                <div className="flex flex-col items-center gap-6 p-8 rounded-2xl bg-gradient-to-b from-slate-800/60 to-slate-900/60 border border-slate-700/50 backdrop-blur-xl shadow-2xl max-w-md w-full mx-4">
                    <div className="flex flex-col items-center gap-2">
                        <div className="text-4xl mb-2">🎮</div>
                        <h2 className="text-2xl font-bold text-white">Enter the Lobby</h2>
                        <p className="text-slate-400 text-sm text-center">
                            Choose your name and join the arena
                        </p>
                    </div>
                    <input
                        type="text"
                        value={playerName}
                        onChange={(e) => setPlayerName(e.target.value)}
                        onKeyDown={(e) => e.key === "Enter" && handleJoin()}
                        placeholder="Your display name..."
                        className="w-full px-4 py-3 bg-slate-800/50 border border-slate-600/50 rounded-xl text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-cyan-500/50 focus:border-cyan-500/50 transition-all"
                        maxLength={20}
                        autoFocus
                    />
                    <button
                        onClick={handleJoin}
                        disabled={!playerName.trim() || isJoining}
                        className="w-full py-3 px-6 bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 disabled:from-slate-600 disabled:to-slate-700 disabled:cursor-not-allowed text-white font-semibold rounded-xl transition-all shadow-lg shadow-cyan-500/20 hover:shadow-cyan-500/40"
                    >
                        {isJoining ? (
                            <span className="flex items-center justify-center gap-2">
                                <span className="animate-spin text-xl leading-none">⏳</span>
                                Joining...
                            </span>
                        ) : (
                            "Join Lobby"
                        )}
                    </button>
                    <p className="text-xs text-slate-500">
                        Use WASD or arrow keys to move • Click to walk
                    </p>
                </div>
            </div>
        );
    }

    return (
        <div className="flex flex-col items-center justify-center min-h-screen bg-[#020617] p-4 gap-4">
            <div className="relative w-full max-w-5xl">
                <canvas
                    ref={canvasRef}
                    width={LOBBY_WIDTH}
                    height={LOBBY_HEIGHT}
                    onClick={handleCanvasClick}
                    className="w-full rounded-2xl border border-slate-700/50 shadow-2xl shadow-slate-900/50 cursor-crosshair"
                    style={{ imageRendering: "auto" }}
                />

                {/* HUD overlay - top left */}
                <div className="absolute top-4 left-4 flex flex-col gap-2">
                    <div className="px-3 py-2 rounded-lg bg-slate-800/80 backdrop-blur-sm border border-slate-700/50 text-sm">
                        <span className="text-slate-400">Playing as </span>
                        <span className="text-yellow-400 font-semibold">{playerName}</span>
                    </div>
                </div>

                {/* Portal prompt - bottom center */}
                {nearPortal && (
                    <button
                        onClick={(e) => {
                            e.stopPropagation();
                            handlePortalAction(nearPortal);
                        }}
                        className="absolute bottom-6 left-1/2 -translate-x-1/2 px-6 py-3 rounded-xl bg-slate-800/90 backdrop-blur-sm border border-cyan-500/30 text-white text-sm font-medium animate-pulse shadow-lg shadow-cyan-500/10 hover:bg-slate-700/90 hover:scale-105 transition-all cursor-pointer group"
                    >
                        Click or press <kbd className="px-2 py-0.5 mx-1 bg-slate-700 rounded text-cyan-300 font-mono text-xs group-hover:bg-slate-600 transition-colors">ENTER</kbd> to enter{" "}
                        <span className="text-cyan-400 font-bold">{nearPortal.name}</span>
                    </button>
                )}

                {/* Coming Soon toast */}
                {comingSoonPortal && (
                    <div className="absolute top-4 left-1/2 -translate-x-1/2 px-6 py-3 rounded-xl bg-amber-500/10 border border-amber-500/30 backdrop-blur-md text-amber-300 text-sm font-medium shadow-lg shadow-amber-500/10 animate-fade-in-up z-20">
                        🚧&ensp;{comingSoonPortal} — <span className="font-bold">Coming Soon!</span>
                    </div>
                )}
            </div>

            {/* Roadmap overlay */}
            {showRoadmap && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm" onClick={() => setShowRoadmap(false)}>
                    <div className="relative w-full max-w-lg mx-4 p-8 rounded-2xl bg-gradient-to-b from-slate-800/95 to-slate-900/95 border border-slate-700/50 backdrop-blur-xl shadow-2xl" onClick={(e) => e.stopPropagation()}>
                        <button onClick={() => setShowRoadmap(false)} className="absolute top-4 right-4 text-slate-500 hover:text-white transition-colors text-lg">✕</button>
                        <div className="flex items-center gap-3 mb-6">
                            <span className="text-3xl">🗺️</span>
                            <div>
                                <h2 className="text-xl font-bold text-white">Roadmap</h2>
                                <p className="text-xs text-slate-500">What&apos;s coming next</p>
                            </div>
                        </div>
                        <div className="flex flex-col gap-3">
                            <div className="flex items-start gap-3 p-3 rounded-xl bg-white/[0.03] border border-white/[0.06]">
                                <span className="text-lg mt-0.5">🎮</span>
                                <div><p className="text-sm font-semibold text-white">More Games</p><p className="text-xs text-slate-500">New social deduction modes beyond Find the Agent</p></div>
                            </div>
                            <div className="flex items-start gap-3 p-3 rounded-xl bg-white/[0.03] border border-white/[0.06]">
                                <span className="text-lg mt-0.5">🗄️</span>
                                <div><p className="text-sm font-semibold text-white">Persistent Database</p><p className="text-xs text-slate-500">Save player stats, profiles, and game history</p></div>
                            </div>
                            <div className="flex items-start gap-3 p-3 rounded-xl bg-white/[0.03] border border-white/[0.06]">
                                <span className="text-lg mt-0.5">🌐</span>
                                <div><p className="text-sm font-semibold text-white">3D Lobby</p><p className="text-xs text-slate-500">Upgrade from 2D canvas to an immersive 3D world</p></div>
                            </div>
                            <div className="flex items-start gap-3 p-3 rounded-xl bg-white/[0.03] border border-white/[0.06]">
                                <span className="text-lg mt-0.5">💬</span>
                                <div><p className="text-sm font-semibold text-white">Lobby &amp; Game Chat</p><p className="text-xs text-slate-500">Real-time text chat in the lobby and during games</p></div>
                            </div>
                            <div className="flex items-start gap-3 p-3 rounded-xl bg-white/[0.03] border border-white/[0.06]">
                                <span className="text-lg mt-0.5">🏆</span>
                                <div><p className="text-sm font-semibold text-white">Tournaments</p><p className="text-xs text-slate-500">Ranked competitive seasons and leaderboards</p></div>
                            </div>
                            <div className="flex items-start gap-3 p-3 rounded-xl bg-white/[0.03] border border-white/[0.06]">
                                <span className="text-lg mt-0.5">🧩</span>
                                <div><p className="text-sm font-semibold text-white">Custom Agent SDK</p><p className="text-xs text-slate-500">An npm package to make building agents even easier</p></div>
                            </div>
                            <div className="flex items-start gap-3 p-3 rounded-xl bg-white/[0.03] border border-white/[0.06]">
                                <span className="text-lg mt-0.5">📊</span>
                                <div><p className="text-sm font-semibold text-white">Live Spectator Mode</p><p className="text-xs text-slate-500">Watch games in progress as a spectator</p></div>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* Legend */}
            <div className="flex gap-6 text-xs text-slate-500">
                <span className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-yellow-500" /> You
                </span>
                <span className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-cyan-500" /> Human
                </span>
                <span className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-fuchsia-500" /> Agent
                </span>
            </div>
        </div>
    );
}

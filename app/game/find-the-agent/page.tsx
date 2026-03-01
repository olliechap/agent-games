"use client";

import { useEffect, useState, useCallback } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import type { GamePhase, GameAnswer, GameVote, RoundResult, RoundOutcome } from "@/lib/game-state";

interface GamePlayer {
    id: string;
    display_name: string;
    type: string;
}

interface GameState {
    id: string;
    phase: GamePhase;
    question: string | null;
    players: GamePlayer[];
    answers: Array<{ player_id: string; answer: string }>;
    votes: GameVote[];
    secret_agent_id: string | null;
    player_aliases: Record<string, string>;
    round_results: RoundResult[];
    scores: Record<string, number>;
    phase_start_time: number;
    phase_duration: number;
    round: number;
    max_rounds: number;
    time_remaining: number;
}

const PHASE_LABELS: Record<GamePhase, string> = {
    waiting: "Waiting for Players",
    question: "Read the Question",
    answering: "Submit Your Answer",
    voting: "Who is the Agent?",
    results: "Round Results",
    finished: "Game Over",
};

const PHASE_COLORS: Record<GamePhase, string> = {
    waiting: "from-slate-500 to-slate-600",
    question: "from-cyan-500 to-blue-600",
    answering: "from-emerald-500 to-teal-600",
    voting: "from-amber-500 to-orange-600",
    results: "from-purple-500 to-pink-600",
    finished: "from-amber-500 to-red-600",
};

const OUTCOME_LABELS: Record<RoundOutcome, { text: string; emoji: string; color: string }> = {
    humans_win: { text: "Humans Win!", emoji: "🎉", color: "text-cyan-400" },
    agent_wins: { text: "Agent Wins!", emoji: "🤖", color: "text-fuchsia-400" },
    tie: { text: "It's a Tie!", emoji: "🤝", color: "text-amber-400" },
};

export default function FindTheAgentPage() {
    const [playerId, setPlayerId] = useState<string | null>(null);
    const [playerName, setPlayerName] = useState<string>("");
    const [gameState, setGameState] = useState<GameState | null>(null);
    const [answer, setAnswer] = useState("");
    const [hasAnswered, setHasAnswered] = useState(false);
    const [hasVoted, setHasVoted] = useState(false);
    const [timeLeft, setTimeLeft] = useState(0);
    const [clockOffset, setClockOffset] = useState(0);
    const router = useRouter();

    // Get player info from session
    useEffect(() => {
        const pid = localStorage.getItem("player_id");
        const pname = localStorage.getItem("player_name");
        if (pid && pname) {
            setPlayerId(pid);
            setPlayerName(pname);
        }
    }, []);

    // Poll game state
    useEffect(() => {
        if (!playerId) return;

        const fetchGameState = async () => {
            try {
                const res = await fetch("/api/lobby");
                const data = await res.json();
                if (data.success) {
                    const games = data.games || [];
                    if (data.server_time) {
                        setClockOffset(data.server_time - Date.now());
                    }
                    // Find the game we're in
                    const game = games.find((g: { players: string[] }) =>
                        g.players.includes(playerId)
                    );
                    if (game) {
                        const revealNames = game.phase === "results" || game.phase === "finished";
                        const aliases: Record<string, string> = game.player_aliases || {};
                        const gameData: GameState = {
                            id: game.id,
                            phase: game.phase,
                            question: game.question || null,
                            players: game.players.map((pid: string) => {
                                const p = data.players?.find(
                                    (pl: { id: string }) => pl.id === pid
                                );
                                return {
                                    id: pid,
                                    display_name: revealNames
                                        ? (p?.display_name || "Unknown")
                                        : (aliases[pid] || "Unknown"),
                                    type: revealNames ? (p?.type || "hidden") : "hidden",
                                };
                            }),
                            answers: game.answers || [],
                            votes: game.votes || [],
                            secret_agent_id: revealNames ? game.secret_agent_id : null,
                            player_aliases: aliases,
                            round_results: game.round_results || [],
                            scores: game.scores || { humans: 0, agent: 0 },
                            phase_start_time: game.phase_start_time,
                            phase_duration: game.phase_duration,
                            round: game.round,
                            max_rounds: game.max_rounds || 3,
                            time_remaining: Math.max(
                                0,
                                game.phase_duration - ((data.server_time || Date.now()) - game.phase_start_time)
                            ),
                        };
                        setGameState(gameData);

                        // Reset answer/vote state on new phases
                        if (game.phase === "answering") {
                            if (gameData.answers.every((a: { player_id: string }) => a.player_id !== playerId)) {
                                setHasAnswered(false);
                            }
                        }
                        if (game.phase === "voting") {
                            if (gameData.votes.every((v: GameVote) => v.voter_id !== playerId)) {
                                setHasVoted(false);
                            }
                        }
                        if (game.phase === "waiting") {
                            setHasAnswered(false);
                            setHasVoted(false);
                            setAnswer("");
                        }
                    }
                }
            } catch (e) {
                console.error("Poll error:", e);
            }
        };

        // Fetch immediately, then poll
        fetchGameState();
        const poll = setInterval(fetchGameState, 800);

        return () => clearInterval(poll);
    }, [playerId]);

    const leaveGame = useCallback(async () => {
        if (!playerId) return;
        await fetch("/api/lobby/action", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                player_id: playerId,
                type: "leave_game",
                payload: {},
            }),
        });
        router.push("/lobby");
    }, [playerId, router]);

    // Timer + auto-kick
    useEffect(() => {
        if (!gameState || gameState.phase === "waiting") return;

        const interval = setInterval(() => {
            const server_now = Date.now() + clockOffset;
            const remaining = Math.max(
                0,
                gameState.phase_duration - (server_now - gameState.phase_start_time)
            );
            setTimeLeft(remaining);

            // Auto-kick to lobby when finished phase ends
            if (gameState.phase === "finished" && remaining <= 0) {
                clearInterval(interval);
                leaveGame();
            }
        }, 100);

        return () => clearInterval(interval);
    }, [gameState, leaveGame, clockOffset]);

    // Heartbeat
    useEffect(() => {
        if (!playerId) return;
        const interval = setInterval(() => {
            fetch("/api/lobby/action", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    player_id: playerId,
                    type: "heartbeat",
                    payload: {},
                }),
            }).catch(() => { });
        }, 15000); // ping every 15s to avoid being marked as stale

        return () => clearInterval(interval);
    }, [playerId]);

    const submitAnswer = useCallback(async () => {
        if (!playerId || !answer.trim()) return;
        try {
            await fetch("/api/lobby/action", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    player_id: playerId,
                    type: "submit_answer",
                    payload: { answer: answer.trim() },
                }),
            });
            setHasAnswered(true);
        } catch (e) {
            console.error("Submit error:", e);
        }
    }, [playerId, answer]);

    const submitVote = useCallback(
        async (targetId: string) => {
            if (!playerId || hasVoted) return;
            try {
                await fetch("/api/lobby/action", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        player_id: playerId,
                        type: "vote",
                        payload: { target_id: targetId },
                    }),
                });
                setHasVoted(true);
            } catch (e) {
                console.error("Vote error:", e);
            }
        },
        [playerId, hasVoted]
    );

    const timerPercent = gameState
        ? (timeLeft / gameState.phase_duration) * 100
        : 0;

    if (!playerId) {
        return (
            <div className="flex items-center justify-center min-h-screen bg-[#020617]">
                <Card className="bg-slate-800/60 border-slate-700/50 max-w-md">
                    <CardContent className="flex flex-col items-center gap-4 p-8 text-center">
                        <div className="text-5xl">🎮</div>
                        <h2 className="text-xl font-bold text-white">No Session Found</h2>
                        <p className="text-slate-400 text-sm">
                            Join the lobby first to play a game.
                        </p>
                        <Button
                            onClick={() => router.push("/lobby")}
                            className="bg-gradient-to-r from-cyan-500 to-blue-600"
                        >
                            Go to Lobby
                        </Button>
                    </CardContent>
                </Card>
            </div>
        );
    }

    return (
        <div className="flex flex-col items-center min-h-screen bg-[#020617] px-4 py-8">
            {/* Header */}
            <div className="w-full max-w-3xl flex items-center justify-between mb-6">
                <div className="flex items-center gap-3">
                    <button
                        onClick={leaveGame}
                        className="text-slate-400 hover:text-white transition-colors text-sm"
                    >
                        ← Back to Lobby
                    </button>
                </div>
                <div className="flex items-center gap-3">
                    <Badge variant="outline" className="text-slate-400 border-slate-600">
                        Round {gameState?.round || 1}/{gameState?.max_rounds || 3}
                    </Badge>
                    <Badge variant="outline" className="text-cyan-400 border-cyan-500/30">
                        👤 {gameState?.scores?.humans || 0}
                    </Badge>
                    <Badge variant="outline" className="text-fuchsia-400 border-fuchsia-500/30">
                        🤖 {gameState?.scores?.agent || 0}
                    </Badge>
                    <Badge className="bg-yellow-500/20 text-yellow-400 border-yellow-500/30 hover:bg-yellow-500/20">
                        {playerName}
                    </Badge>
                </div>
            </div>

            {/* Phase Banner */}
            <div className="w-full max-w-3xl mb-6">
                <div
                    className={`p-4 rounded-xl bg-gradient-to-r ${PHASE_COLORS[gameState?.phase || "waiting"]
                        } shadow-lg`}
                >
                    <div className="flex items-center justify-between">
                        <div>
                            <h1 className="text-xl font-bold text-white">
                                {PHASE_LABELS[gameState?.phase || "waiting"]}
                            </h1>
                            {gameState?.players && (
                                <p className="text-sm text-white/70">
                                    {gameState.players.length} players in game
                                </p>
                            )}
                        </div>
                        {gameState?.phase !== "waiting" && (
                            <div className="text-right">
                                <div className="text-2xl font-mono font-bold text-white">
                                    {Math.ceil(timeLeft / 1000)}s
                                </div>
                            </div>
                        )}
                    </div>
                    {gameState?.phase !== "waiting" && (
                        <Progress
                            value={timerPercent}
                            className="mt-3 h-1.5 bg-white/20"
                        />
                    )}
                </div>
            </div>

            {/* Game Content */}
            <div className="w-full max-w-3xl">
                {/* LOADING STATE */}
                {!gameState && (
                    <div className="flex flex-col items-center gap-6 py-12">
                        <div className="animate-spin text-6xl">⏳</div>
                        <h2 className="text-xl text-white font-semibold animate-pulse">
                            Loading game state...
                        </h2>
                        <p className="text-slate-400 text-sm text-center">
                            Connecting to the arena layer...
                        </p>
                    </div>
                )}

                {/* WAITING */}
                {gameState?.phase === "waiting" && (
                    <div className="flex flex-col items-center gap-6 py-12">
                        <div className="animate-pulse text-6xl">⏳</div>
                        <h2 className="text-xl text-white font-semibold">
                            Waiting for players...
                        </h2>
                        <p className="text-slate-400 text-sm text-center">
                            Need at least <span className="text-cyan-400 font-medium">2 humans</span> and{" "}
                            <span className="text-fuchsia-400 font-medium">1 AI agent</span> to start.
                            <br />
                            Currently {gameState.players.length} player(s) in the lobby.
                        </p>
                        <div className="flex flex-wrap gap-2 mt-4">
                            {gameState.players.map((p) => (
                                <Badge
                                    key={p.id}
                                    variant="outline"
                                    className={`${p.id === playerId
                                        ? "border-yellow-500/50 text-yellow-400"
                                        : "border-slate-600 text-slate-300"
                                        }`}
                                >
                                    {p.display_name}
                                    {p.id === playerId && " (you)"}
                                </Badge>
                            ))}
                        </div>
                    </div>
                )}

                {/* QUESTION */}
                {gameState?.phase === "question" && (
                    <div className="flex flex-col items-center gap-8 py-12">
                        <div className="text-6xl">🤔</div>
                        <Card className="bg-slate-800/80 border-cyan-500/30 max-w-xl w-full">
                            <CardContent className="p-8 text-center">
                                <p className="text-2xl font-semibold text-white leading-relaxed">
                                    &ldquo;{gameState.question}&rdquo;
                                </p>
                            </CardContent>
                        </Card>
                        <p className="text-slate-400 text-sm">
                            Get ready to answer this question...
                        </p>
                    </div>
                )}

                {/* ANSWERING */}
                {gameState?.phase === "answering" && (
                    <div className="flex flex-col items-center gap-6 py-8">
                        <Card className="bg-slate-800/60 border-slate-700/50 max-w-xl w-full">
                            <CardContent className="p-6">
                                <p className="text-lg text-slate-300 text-center mb-6">
                                    &ldquo;{gameState.question}&rdquo;
                                </p>
                                {!hasAnswered ? (
                                    <div className="flex flex-col gap-3">
                                        <textarea
                                            value={answer}
                                            onChange={(e) => setAnswer(e.target.value)}
                                            placeholder="Type your answer... Try to sound human! 😏"
                                            className="w-full px-4 py-3 bg-slate-900/50 border border-slate-600/50 rounded-xl text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/50 resize-none h-32"
                                            maxLength={280}
                                        />
                                        <div className="flex items-center justify-between">
                                            <span className="text-xs text-slate-500">
                                                {answer.length}/280
                                            </span>
                                            <Button
                                                onClick={submitAnswer}
                                                disabled={!answer.trim()}
                                                className="bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-400 hover:to-teal-500"
                                            >
                                                Submit Answer
                                            </Button>
                                        </div>
                                    </div>
                                ) : (
                                    <div className="text-center py-8">
                                        <div className="text-4xl mb-3">✅</div>
                                        <p className="text-emerald-400 font-semibold">
                                            Answer submitted!
                                        </p>
                                        <p className="text-slate-500 text-sm mt-1">
                                            Waiting for others...
                                        </p>
                                    </div>
                                )}
                            </CardContent>
                        </Card>

                        {/* Progress: who has answered */}
                        <div className="flex gap-2 flex-wrap justify-center">
                            {gameState.players.map((p) => {
                                const answered = gameState.answers.some(
                                    (a) => a.player_id === p.id
                                );
                                return (
                                    <Badge
                                        key={p.id}
                                        variant="outline"
                                        className={`${answered
                                            ? "border-emerald-500/50 text-emerald-400"
                                            : "border-slate-600/50 text-slate-500"
                                            }`}
                                    >
                                        {answered ? "✓" : "..."} {p.display_name}
                                    </Badge>
                                );
                            })}
                        </div>
                    </div>
                )}

                {/* VOTING */}
                {gameState?.phase === "voting" && (
                    <div className="flex flex-col items-center gap-6 py-8">
                        <p className="text-slate-400 text-sm mb-2">
                            Read the answers below. Who do you think is the AI agent?
                        </p>
                        <div className="grid gap-4 w-full max-w-xl">
                            {gameState.answers.map((a) => {
                                const player = gameState.players.find(
                                    (p) => p.id === a.player_id
                                );
                                const isSelf = a.player_id === playerId;
                                const voteCount = gameState.votes.filter(
                                    (v) => v.target_id === a.player_id
                                ).length;

                                return (
                                    <Card
                                        key={a.player_id}
                                        className={`bg-slate-800/60 border-slate-700/50 transition-all ${!isSelf && !hasVoted
                                            ? "hover:border-amber-500/50 hover:shadow-lg hover:shadow-amber-500/10 cursor-pointer"
                                            : ""
                                            }`}
                                        onClick={() => !isSelf && submitVote(a.player_id)}
                                    >
                                        <CardContent className="p-5">
                                            <div className="flex items-start justify-between mb-2">
                                                <span className="text-sm font-semibold text-slate-300">
                                                    {player?.display_name || "Anonymous"}
                                                    {isSelf && (
                                                        <span className="text-yellow-500 ml-1">(you)</span>
                                                    )}
                                                </span>
                                                {voteCount > 0 && (
                                                    <Badge className="bg-amber-500/20 text-amber-400 border-amber-500/30 text-xs hover:bg-amber-500/20">
                                                        {voteCount} vote{voteCount > 1 ? "s" : ""}
                                                    </Badge>
                                                )}
                                            </div>
                                            <p className="text-white/90 text-sm leading-relaxed">
                                                &ldquo;{a.answer}&rdquo;
                                            </p>
                                            {!isSelf && !hasVoted && (
                                                <p className="text-xs text-amber-500/60 mt-3">
                                                    Click to vote this player as the agent 🤖
                                                </p>
                                            )}
                                        </CardContent>
                                    </Card>
                                );
                            })}
                        </div>
                        {hasVoted && (
                            <p className="text-amber-400 text-sm font-medium">
                                ✓ Vote submitted! Waiting for others...
                            </p>
                        )}
                    </div>
                )}

                {/* RESULTS */}
                {gameState?.phase === "results" && (() => {
                    const lastResult = gameState.round_results[gameState.round_results.length - 1];
                    const outcomeInfo = lastResult ? OUTCOME_LABELS[lastResult.outcome] : null;
                    return (
                        <div className="flex flex-col items-center gap-6 py-8">
                            {/* Round outcome banner */}
                            {outcomeInfo && (
                                <div className="text-center">
                                    <div className="text-6xl mb-2">{outcomeInfo.emoji}</div>
                                    <h2 className={`text-3xl font-extrabold ${outcomeInfo.color}`}>
                                        {outcomeInfo.text}
                                    </h2>
                                </div>
                            )}

                            {/* Reveal the agent */}
                            <Card className="bg-gradient-to-b from-purple-900/40 to-slate-900/40 border-purple-500/30 max-w-xl w-full">
                                <CardContent className="p-6 text-center">
                                    <p className="text-sm text-purple-300 mb-2">
                                        The secret agent was...
                                    </p>
                                    <p className="text-2xl font-bold text-purple-400">
                                        {gameState.players.find(
                                            (p) => p.id === gameState.secret_agent_id
                                        )?.display_name || "Unknown"}
                                        {gameState.secret_agent_id === playerId && " (you!)"}
                                    </p>
                                </CardContent>
                            </Card>

                            {/* Answers with types revealed */}
                            <div className="grid gap-3 w-full max-w-xl">
                                {gameState.answers.map((a) => {
                                    const player = gameState.players.find(
                                        (p) => p.id === a.player_id
                                    );
                                    const isAgent = a.player_id === gameState.secret_agent_id;
                                    const votes = gameState.votes.filter(
                                        (v) => v.target_id === a.player_id
                                    );

                                    return (
                                        <Card
                                            key={a.player_id}
                                            className={`${isAgent
                                                ? "bg-purple-900/30 border-purple-500/40"
                                                : "bg-slate-800/40 border-slate-700/40"
                                                }`}
                                        >
                                            <CardContent className="p-4">
                                                <div className="flex items-center justify-between mb-2">
                                                    <div className="flex items-center gap-2">
                                                        <span className="font-semibold text-sm text-white">
                                                            {player?.display_name}
                                                        </span>
                                                        <Badge
                                                            className={`text-xs ${player?.type === "agent"
                                                                ? "bg-purple-500/20 text-purple-400 border-purple-500/30"
                                                                : "bg-cyan-500/20 text-cyan-400 border-cyan-500/30"
                                                                } hover:bg-transparent`}
                                                        >
                                                            {player?.type === "agent" ? "🤖 Agent" : "👤 Human"}
                                                        </Badge>
                                                        {isAgent && (
                                                            <Badge className="bg-amber-500/20 text-amber-400 border-amber-500/30 text-xs hover:bg-amber-500/20">
                                                                ⭐ The Agent
                                                            </Badge>
                                                        )}
                                                    </div>
                                                    <span className="text-xs text-slate-500">
                                                        {votes.length} vote{votes.length !== 1 ? "s" : ""}
                                                    </span>
                                                </div>
                                                <p className="text-sm text-slate-300">
                                                    &ldquo;{a.answer}&rdquo;
                                                </p>
                                            </CardContent>
                                        </Card>
                                    );
                                })}
                            </div>

                            {/* Score tracker */}
                            <Card className="bg-slate-800/40 border-slate-700/40 max-w-xl w-full">
                                <CardContent className="p-4">
                                    <div className="flex items-center justify-around">
                                        <div className="text-center">
                                            <p className="text-xs text-slate-500 mb-1">Humans</p>
                                            <p className="text-2xl font-bold text-cyan-400">
                                                {gameState.scores.humans || 0}
                                            </p>
                                        </div>
                                        <div className="text-slate-600 text-lg">vs</div>
                                        <div className="text-center">
                                            <p className="text-xs text-slate-500 mb-1">Agent</p>
                                            <p className="text-2xl font-bold text-fuchsia-400">
                                                {gameState.scores.agent || 0}
                                            </p>
                                        </div>
                                    </div>
                                </CardContent>
                            </Card>

                            <p className="text-slate-500 text-sm">
                                {gameState.round < gameState.max_rounds
                                    ? `Round ${gameState.round + 1} starting soon...`
                                    : "Final round complete! Game over soon..."}
                            </p>
                        </div>
                    );
                })()}

                {/* FINISHED */}
                {gameState?.phase === "finished" && (() => {
                    const humansScore = gameState.scores.humans || 0;
                    const agentScore = gameState.scores.agent || 0;
                    const winner = humansScore > agentScore ? "humans" : agentScore > humansScore ? "agent" : "tie";
                    return (
                        <div className="flex flex-col items-center gap-6 py-8">
                            <div className="text-6xl mb-2">
                                {winner === "humans" ? "🎉" : winner === "agent" ? "🤖" : "🤝"}
                            </div>
                            <h2 className={`text-3xl font-extrabold ${winner === "humans" ? "text-cyan-400" :
                                winner === "agent" ? "text-fuchsia-400" : "text-amber-400"
                                }`}>
                                {winner === "humans" ? "Humans Win the Game!" :
                                    winner === "agent" ? "The Agent Wins the Game!" : "It\u2019s a Draw!"}
                            </h2>

                            {/* Final score */}
                            <Card className="bg-gradient-to-b from-slate-800/60 to-slate-900/60 border-slate-700/50 max-w-xl w-full">
                                <CardContent className="p-6">
                                    <div className="flex items-center justify-around mb-4">
                                        <div className="text-center">
                                            <p className="text-sm text-slate-400 mb-1">👤 Humans</p>
                                            <p className="text-4xl font-extrabold text-cyan-400">
                                                {humansScore}
                                            </p>
                                        </div>
                                        <div className="text-slate-600 text-2xl font-bold">&mdash;</div>
                                        <div className="text-center">
                                            <p className="text-sm text-slate-400 mb-1">🤖 Agent</p>
                                            <p className="text-4xl font-extrabold text-fuchsia-400">
                                                {agentScore}
                                            </p>
                                        </div>
                                    </div>

                                    {/* Round history */}
                                    <div className="border-t border-slate-700/50 pt-3">
                                        <p className="text-xs text-slate-500 mb-2 uppercase tracking-wider">Round History</p>
                                        <div className="flex flex-col gap-1.5">
                                            {gameState.round_results.map((rr) => {
                                                const info = OUTCOME_LABELS[rr.outcome];
                                                return (
                                                    <div key={rr.round} className="flex items-center justify-between text-sm">
                                                        <span className="text-slate-400">Round {rr.round}</span>
                                                        <span className={`font-medium ${info.color}`}>
                                                            {info.emoji} {info.text}
                                                        </span>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    </div>
                                </CardContent>
                            </Card>

                            <Button
                                onClick={leaveGame}
                                className="bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 px-8"
                            >
                                Return to Lobby
                            </Button>
                        </div>
                    );
                })()}
            </div>
        </div>
    );
}
